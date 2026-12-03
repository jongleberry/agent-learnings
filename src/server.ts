import { randomBytes } from 'node:crypto';
import { promisify } from 'node:util';
import { serve } from '@hono/node-server';
import { Pool } from 'pg';
import { z } from 'zod';
import { createApi } from './api.js';
import { openAIEmbeddings } from './embeddings.js';
import { Store } from './store.js';

const envSchema = z.object({
  DATABASE_URL: z.url(),
  HOST: z.string().min(1).default('127.0.0.1'),
  PORT: z.coerce.number().int().min(1).max(65535).default(8787),
  OPENAI_API_KEY: z.string().optional(),
});
const commandSchema = z.union([
  z.tuple([]),
  z.tuple([z.literal('migrate')]),
  z.tuple([z.literal('reindex')]),
  z.tuple([z.literal('token'), z.string().trim().min(1).max(100)]),
]);

async function main() {
  const [command, machine] = commandSchema.parse(process.argv.slice(2));
  const env = envSchema.parse(process.env);
  const pool = new Pool({
    connectionString: env.DATABASE_URL,
    connectionTimeoutMillis: 5000,
    statement_timeout: 10000,
  });
  const store = new Store(pool);
  const embed = env.OPENAI_API_KEY ? openAIEmbeddings(env.OPENAI_API_KEY) : undefined;
  if (command !== undefined) {
    try {
      if (command === 'migrate') {
        await store.migrate();
      } else if (command === 'reindex') {
        if (!embed) throw new Error('Set OPENAI_API_KEY to reindex');
        const pending = await store.pendingEmbeddings(50);
        // One batch bounds provider requests and makes throttling explicit.
        for (const learning of pending) {
          // oxlint-disable-next-line no-await-in-loop -- bound provider concurrency to one
          const embedding = await embed(`${learning.title}\n${learning.markdown}`);
          // oxlint-disable-next-line no-await-in-loop -- store each success before the next request
          await store.putEmbedding(learning.id, learning.version, embedding);
        }
        process.stdout.write(JSON.stringify({ inspected: pending.length }) + '\n');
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
  const app = createApi(store, embed);
  const server = serve({ fetch: app.fetch, hostname: env.HOST, port: env.PORT }, () => {
    process.stdout.write('Agent Learnings listening\n');
  });
  const close = promisify(server.close.bind(server));
  function removeSignalListeners() {
    process.off('SIGINT', shutdown);
    process.off('SIGTERM', shutdown);
  }
  async function closeResources() {
    try {
      await close();
    } finally {
      await pool.end();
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
    pool.end().catch(report);
  }
  server.once('error', onServerError);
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
