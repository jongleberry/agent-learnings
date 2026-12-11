import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { Queue, Worker } from 'glide-mq';
import { afterAll, afterEach, beforeAll, expect, it, onTestFinished, vi } from 'vitest';
import { embeddingConfigSchema } from '../../server/embedding-config.mjs';
import { EmbeddingQueues, connectionFromUrl } from '../../server/embedding-queues.mjs';
import { startEmbeddingWorker } from '../../server/embedding-worker.mjs';
import type { EmbeddingWorker } from '../../server/embedding-worker.mjs';
import { ProviderError } from '../../server/embeddings.mjs';
import type { EmbeddingProvider } from '../../server/embeddings.mjs';
import { Store } from '../../server/store.mjs';
import { ScopedEmbeddingStore } from './scoped-embedding-store.mjs';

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

const provider = {
  model,
  embed: vi.fn<EmbeddingProvider['embed']>(),
} satisfies EmbeddingProvider;
const config = embeddingConfigSchema.parse({
  VALKEY_URL: valkeyUrl,
  EMBEDDING_MODEL: model,
  EMBEDDING_REQUEST_SIZE: '8',
});
// An interval below the schema minimum lets the repeating sweep run within a test.
const fastConfig = { ...config, sweepIntervalMs: 300 };

let worker: EmbeddingWorker | undefined;
let producer: EmbeddingQueues | undefined;

async function start() {
  const prefix = `test-${randomUUID()}`;
  const connection = connectionFromUrl(valkeyUrl!);
  producer = new EmbeddingQueues(connection, prefix);
  worker = await startEmbeddingWorker({
    connection,
    prefix,
    // Sweeps see only this file's fixtures, never another file's.
    store: new ScopedEmbeddingStore(pool, repository),
    provider,
    config: fastConfig,
  });
  return producer;
}

async function create(title: string) {
  return store.create(
    {
      repository,
      paths: ['/'],
      title,
      description: `${title} summary`,
      markdown: `${title} body`,
      source: { harness: 'codex', model: 'Sol', sessionId: 'worker' },
      branch: null,
    },
    machine,
  );
}

async function embeddedModel(id: string) {
  const { rows } = await pool.query<{ model: string | null }>(
    'SELECT openai_embedding_model AS model FROM learnings WHERE id = $1',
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
  await pool.query('DELETE FROM learnings WHERE repository = $1', [repository]);
});

afterAll(async () => {
  await pool.end();
});

it('embeds queued learning versions in combined provider requests and skips stale ones', async () => {
  provider.embed.mockImplementation(async (inputs) => inputs.map(() => vector(1)));
  const current = await Promise.all(['One', 'Two', 'Three'].map(create));
  const stale = await create('Stale');
  await store.update(stale.id, 1, { ...stale, title: 'Stale edited' }, 'Edit', machine);
  // Queued before the consumer starts, so its first fetch takes them together.
  const prefix = `test-${randomUUID()}`;
  const queues = new EmbeddingQueues(connectionFromUrl(valkeyUrl), prefix);
  producer = queues;
  await queues.enqueueEmbeds([...current, stale].map(({ id }) => ({ id, version: 1 })));
  worker = await startEmbeddingWorker({
    connection: connectionFromUrl(valkeyUrl),
    prefix,
    store: new ScopedEmbeddingStore(pool, repository),
    provider,
    config: fastConfig,
  });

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
  // The repeating sweep may embed the edited version 2 on its own; the queued job for the old
  // version 1 must never embed anything, so the old text is never sent.
  const inputs = [...new Set(provider.embed.mock.calls.flatMap(([texts]) => texts))];
  expect(inputs).not.toContain(`${stale.title}\n${stale.description}\n${stale.markdown}`);
  expect(inputs.filter((text) => !text.startsWith('Stale edited')).toSorted()).toEqual(
    current
      .map(({ title, description, markdown }) => `${title}\n${description}\n${markdown}`)
      .toSorted(),
  );
  // Jobs are combined: at least one request carried more than one learning.
  expect(provider.embed.mock.calls.some(([texts]) => texts.length > 1)).toBe(true);
});

it('logs a provider failure with its status and fails a request the provider refuses without retrying', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  provider.embed.mockRejectedValue(new ProviderError('unauthorized', 401, 'req_401'));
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
        status: 401,
        requestId: 'req_401',
      }),
    { timeout: 10_000 },
  );
  expect(await embeddedModel(learning.id)).toBeNull();
});

it('finds and embeds learnings that were never queued', async () => {
  provider.embed.mockImplementation(async (inputs) => inputs.map(() => vector(1)));
  const swept = await create('Swept');
  await start();
  await vi.waitFor(async () => expect(await embeddedModel(swept.id)).toBe(model), {
    timeout: 10_000,
  });
});

it('stores only sanitized errors in the queue, never a message that could echo a credential', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  // Node can put a malformed header value, such as the API key, in its validation message.
  provider.embed.mockRejectedValue(new TypeError('Invalid header value: Bearer sk-fixture-secret'));
  const queues = await start();
  const failed = vi.fn();
  worker!.consumers.embed.on('failed', (_job: unknown, error: Error) => failed(error.message));
  const learning = await create('Leaky');
  await queues.enqueueEmbeds([{ id: learning.id, version: 1 }]);
  await vi.waitFor(() => expect(failed).toHaveBeenCalled(), { timeout: 10_000 });
  for (const [message] of failed.mock.calls) {
    expect(message).not.toContain('sk-fixture-secret');
    expect(message).toContain('TypeError');
  }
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
  vi.spyOn(ScopedEmbeddingStore.prototype, 'sweepPage').mockRejectedValue(
    new TypeError('database unavailable'),
  );
  await start();
  await vi.waitFor(
    () =>
      expect(log).toHaveBeenCalledWith('Agent Learnings embedding job failed', {
        queue: 'agent-learnings-embedding-maintenance',
        job: 'sweep',
        attempt: 0,
        name: 'TypeError',
      }),
    { timeout: 10_000 },
  );
});

it('removes the poll schedule a Batch API build left in Valkey', async () => {
  const prefix = `test-${randomUUID()}`;
  const queues = new EmbeddingQueues(connectionFromUrl(valkeyUrl), prefix);
  producer = queues;
  await queues.maintenance.upsertJobScheduler(
    'batch-poll',
    { every: 60_000 },
    { name: 'batch-poll' },
  );
  worker = await startEmbeddingWorker({
    connection: connectionFromUrl(valkeyUrl),
    prefix,
    store: new ScopedEmbeddingStore(pool, repository),
    provider,
    config: fastConfig,
  });
  expect(await queues.maintenance.getJobScheduler('batch-poll')).toBeFalsy();
  expect(await queues.maintenance.getJobScheduler('sweep')).toBeTruthy();
});

it('writes missing recurring schedules back while the worker runs, after Valkey loses its state', async () => {
  provider.embed.mockImplementation(async (inputs) => inputs.map(() => vector(1)));
  const queues = await start();
  const scheduled = async () => Boolean(await queues.maintenance.getJobScheduler('sweep'));
  await vi.waitFor(async () => expect(await scheduled()).toBe(true));

  // A flush removes every schedule definition; the worker process keeps running.
  await queues.maintenance.removeJobScheduler('sweep');
  // No check that it is gone: the reconciler can restore it before a read.
  const learning = await create('After the flush');

  // The restored sweep embeds the new learning.
  await vi.waitFor(async () => expect(await embeddedModel(learning.id)).toBe(model), {
    timeout: 10_000,
  });
  expect(await scheduled()).toBe(true);
});

it('closes the consumers and queues when a schedule cannot be written at startup', async () => {
  const failure = new TypeError('scheduler unavailable');
  vi.spyOn(Queue.prototype, 'upsertJobScheduler').mockRejectedValue(failure);
  const closeConsumer = vi.spyOn(Worker.prototype, 'close');
  const closeQueue = vi.spyOn(Queue.prototype, 'close');

  await expect(start()).rejects.toBe(failure);

  expect(closeConsumer).toHaveBeenCalledTimes(2);
  // The worker's own queue clients; the producer opened by start() is closed by afterEach.
  expect(closeQueue).toHaveBeenCalledTimes(2);
});

it('force-closing returns promptly while a job waits on the provider, aborting its signal', async () => {
  let signal: AbortSignal | undefined;
  provider.embed.mockImplementation(
    (_inputs, _timeout, abort) =>
      new Promise((_resolve, reject) => {
        signal = abort;
        abort?.addEventListener('abort', () => reject(abort.reason), { once: true });
      }),
  );
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const queues = await start();
  const learning = await create('Waiting');
  await queues.enqueueEmbeds([{ id: learning.id, version: 1 }]);
  await vi.waitFor(() => expect(signal).toBeDefined(), { timeout: 10_000 });

  const started = Date.now();
  await worker!.close();
  worker = undefined;

  expect(signal!.aborted).toBe(true);
  expect(Date.now() - started).toBeLessThan(5000);
});

it('aborts a batch that holds job signals glide-mq did not abort, as soon as closing starts', async () => {
  let signal: AbortSignal | undefined;
  provider.embed.mockImplementation(
    (_inputs, _timeout, abort) =>
      new Promise((_resolve, reject) => {
        signal = abort;
        abort?.addEventListener('abort', () => reject(abort.reason), { once: true });
      }),
  );
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  // Stands in for a batch activated after close(true) began: glide-mq never aborts its job signals.
  // The method is private and inherited, so an own property on Worker.prototype shadows it until removed.
  expect(Reflect.get(Worker.prototype, 'abortActiveJobsForClose')).toBeTypeOf('function');
  Reflect.set(Worker.prototype, 'abortActiveJobsForClose', () => undefined);
  onTestFinished(() => {
    Reflect.deleteProperty(Worker.prototype, 'abortActiveJobsForClose');
  });
  const queues = await start();
  const learning = await create('Activated late');
  await queues.enqueueEmbeds([{ id: learning.id, version: 1 }]);
  await vi.waitFor(() => expect(signal).toBeDefined(), { timeout: 10_000 });

  const started = Date.now();
  await worker!.close();
  worker = undefined;

  expect(signal!.aborted).toBe(true);
  expect(Date.now() - started).toBeLessThan(5000);
});
