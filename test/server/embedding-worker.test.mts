import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import { embeddingConfigSchema } from '../../server/embedding-config.mjs';
import { EmbeddingQueues, connectionFromUrl } from '../../server/embedding-queues.mjs';
import { EmbeddingStore } from '../../server/embedding-store.mjs';
import type { SweptLearning } from '../../server/embedding-store.mjs';
import { startEmbeddingWorker } from '../../server/embedding-worker.mjs';
import type { EmbeddingWorker } from '../../server/embedding-worker.mjs';
import { ProviderError } from '../../server/embeddings.mjs';
import type { EmbeddingProvider } from '../../server/embeddings.mjs';
import { Store } from '../../server/store.mjs';

const connectionString = process.env.TEST_DATABASE_URL;
if (!connectionString) throw new Error('Set TEST_DATABASE_URL to a PostgreSQL 18 test database');
const valkeyUrl = process.env.TEST_VALKEY_URL;
if (!valkeyUrl) throw new Error('Set TEST_VALKEY_URL to a Valkey 7 or newer test server');

vi.setConfig({ testTimeout: 20_000 });

const pool = new Pool({ connectionString, connectionTimeoutMillis: 2000 });
const store = new Store(pool);
const model = `test-worker-model-${randomUUID()}`;
const repository = `test-worker/${randomUUID()}`;
const machine = `test-worker-${randomUUID()}`;
const vector = (first: number) => Array.from({ length: 1536 }, (_, index) => (index ? 0 : first));

/** The sweep reads every learning in the shared test database; this file's sweep only sees its own. */
class ScopedStore extends EmbeddingStore {
  override async sweepPage(
    after: string,
    size: number,
    forModel: string,
  ): Promise<SweptLearning[]> {
    const page = await super.sweepPage(after, size, forModel);
    const { rows } = await pool.query<{ id: string }>(
      'SELECT id FROM learnings WHERE repository = $1',
      [repository],
    );
    const own = new Set(rows.map(({ id }) => id));
    return page.filter(({ id }) => own.has(id));
  }
}

const batchOutcomes = new Map<string, Awaited<ReturnType<EmbeddingProvider['getBatch']>>>();
const provider = {
  model,
  embed: vi.fn<EmbeddingProvider['embed']>(),
  submitBatch: vi.fn<EmbeddingProvider['submitBatch']>(),
  getBatch: vi.fn<EmbeddingProvider['getBatch']>(
    async (id) => batchOutcomes.get(id) ?? { state: 'pending' },
  ),
} satisfies EmbeddingProvider;
const config = embeddingConfigSchema.parse({
  VALKEY_URL: valkeyUrl,
  EMBEDDING_MODEL: model,
  EMBEDDING_REQUEST_SIZE: '8',
});
// Intervals below the schema minimum let the repeating jobs run within a test.
const fastConfig = { ...config, sweepIntervalMs: 300, batchPollIntervalMs: 300 };

let worker: EmbeddingWorker | undefined;
let producer: EmbeddingQueues | undefined;

async function start() {
  const prefix = `test-${randomUUID()}`;
  const connection = connectionFromUrl(valkeyUrl!);
  producer = new EmbeddingQueues(connection, prefix);
  worker = await startEmbeddingWorker({
    connection,
    prefix,
    store: new ScopedStore(pool),
    provider,
    config: fastConfig,
  });
  return producer;
}

async function create(title: string) {
  return store.create(
    {
      repository,
      paths: [],
      title,
      markdown: `${title} body`,
      source: { harness: 'codex', model: 'Sol', sessionId: 'worker' },
    },
    machine,
  );
}

async function embeddedModel(id: string) {
  const { rows } = await pool.query<{ model: string | null }>(
    'SELECT embedding_model AS model FROM learnings WHERE id = $1',
    [id],
  );
  return rows[0]!.model;
}

beforeAll(async () => {
  await store.migrate();
});

afterEach(async () => {
  await worker?.close();
  await producer?.close();
  worker = undefined;
  producer = undefined;
  vi.restoreAllMocks();
  provider.embed.mockReset();
  provider.submitBatch.mockReset();
  batchOutcomes.clear();
  await pool.query('DELETE FROM learnings WHERE repository = $1', [repository]);
  await pool.query('DELETE FROM embedding_batches WHERE model = $1', [model]);
});

afterAll(async () => {
  await pool.end();
});

it('embeds queued learning versions in combined provider requests and skips stale ones', async () => {
  provider.embed.mockImplementation(async (inputs) => inputs.map(() => vector(1)));
  const queues = await start();
  const current = await Promise.all(['One', 'Two', 'Three'].map(create));
  const stale = await create('Stale');
  await store.update(stale.id, 1, { ...stale, title: 'Stale edited' }, 'Edit', machine);

  await queues.enqueueEmbeds([...current, stale].map(({ id }) => ({ id, version: 1 })));

  await vi.waitFor(
    async () => {
      expect(await Promise.all(current.map(({ id }) => embeddedModel(id)))).toEqual([
        model,
        model,
        model,
      ]);
    },
    { timeout: 10_000 },
  );
  expect(await embeddedModel(stale.id)).toBeNull();
  const inputs = provider.embed.mock.calls.flatMap(([texts]) => texts);
  expect(inputs.toSorted()).toEqual(
    current.map(({ title, markdown }) => `${title}\n${markdown}`).toSorted(),
  );
});

it('logs a provider failure with its status and fails an invalid request without retrying', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  provider.embed.mockRejectedValue(new ProviderError('rejected', 400, 'req_400'));
  const queues = await start();
  const learning = await create('Rejected');

  await queues.enqueueEmbeds([{ id: learning.id, version: 1 }]);

  await vi.waitFor(
    () =>
      expect(log).toHaveBeenCalledWith('Agent Learnings embedding job failed', {
        queue: 'agent-learnings-embed',
        job: 'embed',
        attempt: 0,
        name: 'ProviderError',
        status: 400,
        requestId: 'req_400',
      }),
    { timeout: 10_000 },
  );
  expect(await embeddedModel(learning.id)).toBeNull();
});

it('finds learnings that were never queued, submits reserved batches, and collects their results', async () => {
  provider.embed.mockImplementation(async (inputs) => inputs.map(() => vector(1)));
  provider.submitBatch.mockResolvedValue(`${model}-provider`);
  const swept = await create('Swept');
  const batched = await create('Batched');
  const batchId = await new EmbeddingStore(pool).reserveBatch(model, [
    { id: batched.id, version: 1 },
  ]);
  await start();
  await producer!.enqueueBatchSubmit(batchId);

  await vi.waitFor(async () => expect(await embeddedModel(swept.id)).toBe(model), {
    timeout: 10_000,
  });
  await vi.waitFor(() => expect(provider.submitBatch).toHaveBeenCalledOnce(), { timeout: 10_000 });

  batchOutcomes.set(`${model}-provider`, {
    state: 'completed',
    failedLines: 0,
    results: [{ customId: `${batched.id}:1`, embedding: vector(1) }],
  });
  await vi.waitFor(async () => expect(await embeddedModel(batched.id)).toBe(model), {
    timeout: 10_000,
  });
});

it('logs consumer errors instead of crashing the process', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  await start();
  worker!.consumers.embed.emit('error', new TypeError('connection lost'));
  worker!.consumers.maintenance.emit('error', new TypeError('connection lost'));
  expect(log).toHaveBeenCalledWith('Agent Learnings embedding worker error', {
    queue: 'agent-learnings-embed',
    name: 'TypeError',
  });
  expect(log).toHaveBeenCalledWith('Agent Learnings embedding worker error', {
    queue: 'agent-learnings-embedding-maintenance',
    name: 'TypeError',
  });
});

it('logs a failing maintenance job and keeps running', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  provider.embed.mockImplementation(async (inputs) => inputs.map(() => vector(1)));
  provider.submitBatch.mockRejectedValue(new ProviderError('unavailable', 503));
  const learning = await create('Unsubmitted');
  const batchId = await new EmbeddingStore(pool).reserveBatch(model, [
    { id: learning.id, version: 1 },
  ]);
  await start();
  await producer!.enqueueBatchSubmit(batchId);

  await vi.waitFor(
    () =>
      expect(log).toHaveBeenCalledWith('Agent Learnings embedding job failed', {
        queue: 'agent-learnings-embedding-maintenance',
        job: 'batch-submit',
        attempt: 0,
        name: 'ProviderError',
        status: 503,
        requestId: undefined,
      }),
    { timeout: 10_000 },
  );
});
