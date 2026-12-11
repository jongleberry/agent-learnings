import { randomBytes } from 'node:crypto';
import { serve } from '@hono/node-server';
import { Pool } from 'pg';
import { z } from 'zod';
import { createApi } from './api.mjs';
import { embeddingConfigSchema } from './embedding-config.mjs';
import type { EmbeddingConfig } from './embedding-config.mjs';
import { EmbeddingQueues, connectionFromUrl, queuePrefix } from './embedding-queues.mjs';
import { EmbeddingStore } from './embedding-store.mjs';
import { queryEmbedder } from './embeddings.mjs';
import type { EmbeddingProvider } from './embeddings.mjs';
import { geminiEmbeddings } from './gemini.mjs';
import { learningLimitsSchema } from './learning-limits.mjs';
import { openAIEmbeddings } from './openai.mjs';
import { Store } from './store.mjs';

const envSchema = z.object({
  DATABASE_URL: z.url(),
  HOST: z.string().min(1).default('127.0.0.1'),
  PORT: z.coerce.number().int().min(1).max(65535).default(8787),
  OPENAI_API_KEY: z.string().optional(),
  GEMINI_API_KEY: z.string().optional(),
});
type Env = z.output<typeof envSchema>;

/** The key each provider reads, named in errors. */
const keyNames = { openai: 'OPENAI_API_KEY', gemini: 'GEMINI_API_KEY' } as const;

/** The configured provider, or nothing when its API key is not set. */
function embeddingProvider(env: Env, config: EmbeddingConfig): EmbeddingProvider | undefined {
  if (config.provider === 'gemini')
    return env.GEMINI_API_KEY ? geminiEmbeddings(env.GEMINI_API_KEY, config.model) : undefined;
  return env.OPENAI_API_KEY ? openAIEmbeddings(env.OPENAI_API_KEY, config.model) : undefined;
}
const commandSchema = z.union([
  z.tuple([]),
  z.tuple([z.literal('migrate')]),
  z.tuple([z.literal('worker')]),
  z.tuple([z.literal('token'), z.string().trim().min(1).max(100)]),
]);

async function main() {
  const [command, machine] = commandSchema.parse(process.argv.slice(2));
  const env = envSchema.parse(process.env);
  const embedding = embeddingConfigSchema.parse(process.env);
  const limits = learningLimitsSchema.parse(process.env);
  const pool = new Pool({
    connectionString: env.DATABASE_URL,
    connectionTimeoutMillis: 5000,
    statement_timeout: 10000,
  });
  if (command === 'worker') {
    await runWorker(pool, embeddingProvider(env, embedding), embedding);
    return;
  }
  const store = new Store(pool);
  if (command !== undefined) {
    try {
      if (command === 'migrate') {
        await store.migrate();
      } else {
        const token = randomBytes(32).toString('base64url');
        await store.provision(machine, token);
        process.stdout.write(`${token}\n`);
      }
    } finally {
      await pool.end();
    }
    return;
  }
  const provider = embeddingProvider(env, embedding);
  const queues = embedding.valkeyUrl
    ? new EmbeddingQueues(connectionFromUrl(embedding.valkeyUrl), queuePrefix)
    : undefined;
  if (!queues) console.error('Agent Learnings indexing is off: set VALKEY_URL to queue embeddings');
  const app = createApi(store, {
    embed: provider && queryEmbedder(provider, pool),
    enqueueEmbed: queues && ((learning) => queues.enqueueEmbeds([learning])),
    limits,
  });
  const server = serve({ fetch: app.fetch, hostname: env.HOST, port: env.PORT }, () => {
    process.stdout.write('Agent Learnings listening\n');
  });
  function removeSignalListeners() {
    process.off('SIGINT', shutdown);
    process.off('SIGTERM', shutdown);
  }
  async function closeResources() {
    try {
      await server[Symbol.asyncDispose]();
    } finally {
      try {
        await queues?.close();
      } finally {
        await pool.end();
      }
    }
  }
  function shutdown() {
    removeSignalListeners();
    closeResources().catch(report);
  }
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
  function onServerError(error: Error) {
    removeSignalListeners();
    report(error);
    // oxlint-disable-next-line promise/no-promise-in-callback -- Node's error listener is synchronous.
    closeResources().catch(report);
  }
  server.once('error', onServerError);
}

/** Runs the embedding worker until a signal asks it to stop. */
async function runWorker(
  pool: Pool,
  provider: EmbeddingProvider | undefined,
  config: EmbeddingConfig,
) {
  if (!provider || !config.valkeyUrl) {
    await pool.end();
    throw new Error(`Set ${keyNames[config.provider]} and VALKEY_URL to run the worker`);
  }
  // Loaded here so the API process never imports the worker.
  const { startEmbeddingWorker } = await import('./embedding-worker.mjs');
  const worker = await startEmbeddingWorker({
    connection: connectionFromUrl(config.valkeyUrl),
    prefix: queuePrefix,
    store: new EmbeddingStore(pool, config.provider),
    provider,
    config,
  }).catch(async (error: unknown) => {
    // The worker closed its consumers and queues; release the pool so the process exits non-zero.
    await pool.end();
    throw error;
  });
  process.stdout.write('Agent Learnings embedding worker running\n');
  function stop() {
    process.off('SIGINT', stop);
    process.off('SIGTERM', stop);
    worker
      .close()
      .finally(() => pool.end())
      .catch(report);
  }
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
}

function report(error: unknown) {
  const detail =
    error instanceof z.ZodError
      ? error.issues.map(({ path, message }) => ({ path, message }))
      : error instanceof Error
        ? error.message
        : 'Unknown error';
  console.error('Agent Learnings server failed', detail);
  process.exitCode = 1;
}

main().catch(report);
