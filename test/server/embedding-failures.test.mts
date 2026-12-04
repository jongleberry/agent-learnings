import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { pollBatches, submitBatch } from '../../server/embedding-batches.mjs';
import { embedVersions, sweepPage } from '../../server/embedding-jobs.mjs';
import type { JobContext } from '../../server/embedding-jobs.mjs';
import { EmbeddingStore, sweepStart } from '../../server/embedding-store.mjs';
import { ProviderError } from '../../server/embeddings.mjs';
import type { BatchLine, EmbeddingProvider } from '../../server/embeddings.mjs';
import { Store } from '../../server/store.mjs';
import { ScopedEmbeddingStore } from './scoped-embedding-store.mjs';

const connectionString = process.env.TEST_DATABASE_URL;
if (!connectionString) throw new Error('Set TEST_DATABASE_URL to a PostgreSQL 18 test database');

const pool = new Pool({ connectionString, connectionTimeoutMillis: 2000 });
const store = new Store(pool);
const model = `test-failures-model-${randomUUID()}`;
const repository = `test-failures/${randomUUID()}`;
const machine = `test-failures-${randomUUID()}`;
const embeddings = new ScopedEmbeddingStore(pool, repository, model);
const vector = (first: number) => Array.from({ length: 1536 }, (_, index) => (index ? 0 : first));

type BatchOutcome = Awaited<ReturnType<EmbeddingProvider['getBatch']>>;
const outcomes = new Map<string, BatchOutcome | Error>();
const files = new Map<string, BatchLine[] | Error>();
const provider = {
  model,
  embed: vi.fn<EmbeddingProvider['embed']>(),
  submitBatch: vi.fn<EmbeddingProvider['submitBatch']>(),
  getBatch: vi.fn<EmbeddingProvider['getBatch']>(async (id) => {
    const outcome = outcomes.get(id) ?? { state: 'pending' };
    if (outcome instanceof Error) throw outcome;
    return outcome;
  }),
  readBatchFile: vi.fn<EmbeddingProvider['readBatchFile']>(async function* (id) {
    const lines = files.get(id) ?? [];
    if (lines instanceof Error) throw lines;
    yield* lines;
  }),
  cancelBatch: vi.fn<EmbeddingProvider['cancelBatch']>().mockResolvedValue(undefined),
} satisfies EmbeddingProvider;
const queue = {
  enqueueEmbeds: vi.fn<JobContext['queue']['enqueueEmbeds']>().mockResolvedValue(undefined),
  enqueueBatchSubmit: vi
    .fn<JobContext['queue']['enqueueBatchSubmit']>()
    .mockResolvedValue(undefined),
  enqueueSweepPage: vi.fn<JobContext['queue']['enqueueSweepPage']>().mockResolvedValue(undefined),
};
const context: JobContext = {
  store: embeddings,
  provider,
  queue,
  config: { sweepScan: 1000, batchThreshold: 50_000, batchApi: true },
};

async function create(title: string) {
  return store.create(
    {
      repository,
      paths: [],
      title,
      markdown: `${title} body`,
      source: { harness: 'codex', model: 'Sol', sessionId: 'failures' },
    },
    machine,
  );
}

/** Stale flags the sweep reports for the given learnings. */
async function staleFlags(forModel: string, ...ids: string[]) {
  const page = await embeddings.sweepPage(sweepStart, 1000, forModel);
  return ids.map((id) => page.find((row) => row.id === id)?.stale);
}

async function embeddedIds() {
  const { rows } = await pool.query<{ id: string }>(
    'SELECT id FROM learnings WHERE repository = $1 AND embedding IS NOT NULL',
    [repository],
  );
  return rows.map(({ id }) => id).toSorted();
}

/** Reserves the learnings, marks the batch submitted, and returns its ids. */
async function submittedBatch(...learnings: { id: string }[]) {
  const batchId = await embeddings.reserveBatch(
    model,
    learnings.map(({ id }) => ({ id, version: 1 })),
  );
  const providerId = `${model}-provider-${batchId}`;
  await embeddings.markSubmitted(batchId, providerId);
  return { batchId, providerId };
}

beforeAll(async () => {
  await store.migrate();
});

beforeEach(() => {
  provider.embed.mockImplementation(async (inputs) => inputs.map(() => vector(1)));
});

afterEach(async () => {
  vi.clearAllMocks();
  vi.restoreAllMocks();
  outcomes.clear();
  files.clear();
  await pool.query('DELETE FROM learnings WHERE repository = $1', [repository]);
  await pool.query('DELETE FROM embedding_batches WHERE model LIKE $1', [`${model}%`]);
});

afterAll(async () => {
  await pool.end();
});

it('saves the valid vector next to a permanently rejected input and skips it until it is edited', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const good = await create('Good');
  const bad = await create('OVERSIZED');
  provider.embed.mockImplementation(async (inputs) => {
    if (inputs.some((text) => text.includes('OVERSIZED'))) throw new ProviderError('too long', 400);
    return inputs.map(() => vector(1));
  });

  const written = await embedVersions(context, [
    { id: good.id, version: 1 },
    { id: bad.id, version: 1 },
  ]);

  expect(written).toBe(1);
  expect(provider.embed).toHaveBeenCalledTimes(3);
  expect(await embeddedIds()).toEqual([good.id]);
  const rejections = await pool.query(
    'SELECT learning_id, version, model FROM embedding_rejections WHERE learning_id = ANY($1::uuid[])',
    [[good.id, bad.id]],
  );
  expect(rejections.rows).toEqual([{ learning_id: bad.id, version: 1, model }]);
  // The log names the rejected version and model, never the learning text.
  expect(log).toHaveBeenCalledWith('Agent Learnings embedding rejected for good', {
    model,
    id: bad.id,
    version: 1,
  });
  expect(JSON.stringify(log.mock.calls)).not.toContain('OVERSIZED');
  expect(await staleFlags(model, good.id, bad.id)).toEqual([false, false]);
  // Another model may accept the text, so a model change makes it eligible again.
  expect(await staleFlags(`${model}-next`, bad.id)).toEqual([true]);

  await store.update(bad.id, 1, { ...bad, title: 'Short again' }, 'Shorten', machine);
  expect(await staleFlags(model, bad.id)).toEqual([true]);
});

it('records a lone rejected input without failing the job', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const bad = await create('OVERSIZED');
  provider.embed.mockRejectedValue(new ProviderError('too long', 400));
  await expect(embedVersions(context, [{ id: bad.id, version: 1 }])).resolves.toBe(0);
  expect(await staleFlags(model, bad.id)).toEqual([false]);
});

it('lets a transient failure during the one-by-one retry reach the job', async () => {
  const first = await create('First');
  const second = await create('Second');
  provider.embed
    .mockRejectedValueOnce(new ProviderError('bad input', 400))
    .mockRejectedValue(new ProviderError('unavailable', 503));
  await expect(
    embedVersions(context, [
      { id: first.id, version: 1 },
      { id: second.id, version: 1 },
    ]),
  ).rejects.toMatchObject({ status: 503 });
  expect(await staleFlags(model, first.id, second.id)).toEqual([true, true]);
});

it('keeps a backlog on the direct endpoint when the Batch API is off', async () => {
  const learning = await create('Direct');
  const result = await sweepPage(
    { ...context, config: { sweepScan: 1000, batchThreshold: 1, batchApi: false } },
    {},
  );
  expect(result.batched).toBe(false);
  expect(queue.enqueueBatchSubmit).not.toHaveBeenCalled();
  expect(queue.enqueueEmbeds).toHaveBeenCalledWith([
    expect.objectContaining({ id: learning.id, version: 1 }),
  ]);
});

it('embeds a batch reserved while the Batch API was on directly once it is off, without uploading it', async () => {
  const learning = await create('Reserved before opt-out');
  const batchId = await embeddings.reserveBatch(model, [{ id: learning.id, version: 1 }]);
  await submitBatch({ ...context, config: { ...context.config, batchApi: false } }, batchId);
  expect(provider.submitBatch).not.toHaveBeenCalled();
  await expect(embeddings.batch(batchId)).resolves.toEqual({ status: 'failed', model });
  expect(queue.enqueueEmbeds).toHaveBeenCalledWith([{ id: learning.id, version: 1 }]);
});

it('releases a batch reserved under another model without submitting it', async () => {
  const learning = await create('Switched');
  const batchId = await embeddings.reserveBatch(`${model}-old`, [{ id: learning.id, version: 1 }]);

  await submitBatch(context, batchId);

  expect(provider.submitBatch).not.toHaveBeenCalled();
  await expect(embeddings.batch(batchId)).resolves.toEqual({
    status: 'failed',
    model: `${model}-old`,
  });
  expect(await staleFlags(model, learning.id)).toEqual([true]);
});

it('finds the batch the provider accepted when its reply or the database write was lost', async () => {
  const learning = await create('Lost reply');
  const batchId = await embeddings.reserveBatch(model, [{ id: learning.id, version: 1 }]);
  const created = new Map<string, string>();
  let attempts = 0;
  // Like the provider: a submission key creates one batch, and a repeat finds it.
  provider.submitBatch.mockImplementation(async (_requests, submissionId) => {
    attempts += 1;
    const accepted = created.get(submissionId) ?? `${model}-accepted`;
    created.set(submissionId, accepted);
    // The first reply is lost after the provider accepted the batch.
    if (attempts === 1) throw new ProviderError('connection reset');
    return accepted;
  });

  await expect(submitBatch(context, batchId)).rejects.toThrow('connection reset');
  await expect(embeddings.batch(batchId)).resolves.toEqual({ status: 'pending', model });
  await submitBatch(context, batchId);

  expect(provider.submitBatch.mock.calls.map(([, submissionId]) => submissionId)).toEqual([
    batchId,
    batchId,
  ]);
  expect(created.size).toBe(1);
  await expect(embeddings.batch(batchId)).resolves.toEqual({ status: 'submitted', model });
});

it('accounts for every reserved version of a partly failed batch and requeues the retryable ones', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const [done, rejected, flaky, missing] = await Promise.all(
    ['Done', 'Rejected', 'Flaky', 'Missing'].map(create),
  );
  const { batchId, providerId } = await submittedBatch(done!, rejected!, flaky!, missing!);
  outcomes.set(providerId, { state: 'completed', outputFileId: 'out', errorFileId: 'err' });
  files.set('out', [{ customId: `${done!.id}:1`, embedding: vector(1) }]);
  files.set('err', [
    { customId: `${rejected!.id}:1`, permanent: true },
    { customId: `${flaky!.id}:1`, permanent: false },
    { customId: 'not-a-learning', permanent: true },
  ]);

  await pollBatches(context);

  expect(await embeddedIds()).toEqual([done!.id]);
  const requeued = queue.enqueueEmbeds.mock.calls.flatMap(([versions]) => versions);
  expect(requeued.map(({ id }) => id).toSorted()).toEqual([flaky!.id, missing!.id].toSorted());
  expect(await staleFlags(model, rejected!.id, flaky!.id, missing!.id)).toEqual([
    false,
    true,
    true,
  ]);
  await expect(embeddings.batch(batchId)).resolves.toEqual({ status: 'partial', model });
  const items = await pool.query('SELECT 1 FROM embedding_batch_items WHERE batch_id = $1', [
    batchId,
  ]);
  expect(items.rowCount).toBe(0);
  expect(log).toHaveBeenCalledWith('Agent Learnings embedding batch completed partially', {
    batchId,
    reserved: 4,
    written: 1,
    rejected: 1,
    retried: 2,
  });
});

it('writes a large result file in bounded chunks', async () => {
  const learning = await create('Chunked');
  const { providerId } = await submittedBatch(learning);
  outcomes.set(providerId, { state: 'completed', outputFileId: 'out', errorFileId: undefined });
  const others: BatchLine[] = Array.from({ length: 250 }, () => ({
    customId: `${randomUUID()}:1`,
    embedding: vector(2),
  }));
  files.set('out', [{ customId: `${learning.id}:1`, embedding: vector(1) }, ...others]);
  vi.spyOn(console, 'info').mockImplementation(() => undefined);
  const put = vi.spyOn(EmbeddingStore.prototype, 'putEmbeddings');

  await pollBatches(context);

  expect(put.mock.calls.map(([, chunk]) => chunk.length)).toEqual([100, 100, 51]);
  expect(await embeddedIds()).toEqual([learning.id]);
});

it('leaves a batch reserved when reading its results fails midway', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const learning = await create('Interrupted');
  const { batchId, providerId } = await submittedBatch(learning);
  outcomes.set(providerId, { state: 'completed', outputFileId: 'out', errorFileId: 'err' });
  files.set('out', [{ customId: `${learning.id}:1`, embedding: vector(1) }]);
  files.set('err', new ProviderError('download failed', 503, 'req_3'));

  await pollBatches(context);

  expect(log).toHaveBeenCalledWith('Agent Learnings embedding batch check failed', {
    batchId,
    name: 'ProviderError',
    status: 503,
    requestId: 'req_3',
  });
  await expect(embeddings.batch(batchId)).resolves.toEqual({ status: 'submitted', model });
  const items = await pool.query('SELECT 1 FROM embedding_batch_items WHERE batch_id = $1', [
    batchId,
  ]);
  expect(items.rowCount).toBe(1);
});

it('cancels and releases a batch still unfinished 25 hours after submission', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const learning = await create('Overdue');
  const { batchId, providerId } = await submittedBatch(learning);
  await pool.query(
    "UPDATE embedding_batches SET submitted_at = now() - interval '26 hours' WHERE id = $1",
    [batchId],
  );

  await pollBatches(context);

  expect(provider.cancelBatch).toHaveBeenCalledWith(providerId);
  await expect(embeddings.batch(batchId)).resolves.toEqual({ status: 'failed', model });
  expect(queue.enqueueEmbeds).toHaveBeenCalledWith([{ id: learning.id, version: 1 }]);
  expect(await staleFlags(model, learning.id)).toEqual([true]);
  expect(log).toHaveBeenCalledWith('Agent Learnings embedding batch did not complete', {
    batchId,
    reason: 'overdue',
    requeued: 1,
  });
});

it('releases an overdue batch whose status cannot be read, even if the cancel fails', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const learning = await create('Unreadable');
  const { batchId, providerId } = await submittedBatch(learning);
  await pool.query(
    "UPDATE embedding_batches SET submitted_at = now() - interval '26 hours' WHERE id = $1",
    [batchId],
  );
  outcomes.set(providerId, new ProviderError('gone', 404, 'req_4'));
  provider.cancelBatch.mockRejectedValueOnce(new ProviderError('gone', 404, 'req_5'));

  await pollBatches(context);

  expect(log).toHaveBeenCalledWith('Agent Learnings embedding batch cancel failed', {
    batchId,
    name: 'ProviderError',
    status: 404,
    requestId: 'req_5',
  });
  await expect(embeddings.batch(batchId)).resolves.toEqual({ status: 'failed', model });
  expect(await staleFlags(model, learning.id)).toEqual([true]);
});

it('compares semantic distance only with vectors made by the query model', async () => {
  const current = await create('Shared keyword');
  const older = await create('Shared keyword');
  await embeddings.putEmbeddings(model, [{ id: current.id, version: 1, embedding: vector(1) }]);
  await embeddings.putEmbeddings('older-model', [
    { id: older.id, version: 1, embedding: vector(1) },
  ]);
  const query = { embedding: vector(1), model };

  const semantic = await store.search({ repository, mode: 'semantic', limit: 10 }, query);
  expect(semantic.map(({ id }) => id)).toEqual([current.id]);
  // Keyword scoring still finds the learning whose vector another model made.
  const hybrid = await store.search(
    { repository, mode: 'hybrid', query: 'shared keyword', limit: 10 },
    query,
  );
  expect(hybrid.map(({ id }) => id)).toEqual([current.id, older.id]);
});
