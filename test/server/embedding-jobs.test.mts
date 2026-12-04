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
const embeddings = new EmbeddingStore(pool);
// A model name no other run uses, so this file's batches and embeddings are identifiable.
const model = `test-model-${randomUUID()}`;
const repository = `test-jobs/${randomUUID()}`;
const machine = `test-jobs-${randomUUID()}`;
// Sweeps this file's learnings and maintains this model's batches only, so another file's fixtures
// are never reserved, submitted, or released through this file's provider mock. Pruning stays
// global for the pruning assertion.
const scoped = new ScopedEmbeddingStore(pool, repository, model, { prunes: true });

const vector = (first: number) => Array.from({ length: 1536 }, (_, index) => (index ? 0 : first));

async function create(title: string) {
  return store.create(
    {
      repository,
      paths: [],
      title,
      markdown: `${title} body`,
      source: { harness: 'codex', model: 'Sol', sessionId: 'jobs' },
    },
    machine,
  );
}

type BatchOutcome = Awaited<ReturnType<EmbeddingProvider['getBatch']>>;
const outcomes = new Map<string, BatchOutcome | Error>();
const files = new Map<string, BatchLine[] | Error>();

/** The text the worker embeds for a learning: title, newline, Markdown. */
const embeddedText = (learning: { title: string; markdown: string }) =>
  `${learning.title}\n${learning.markdown}`;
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
  store: scoped,
  provider,
  queue,
  config: { sweepScan: 1000, batchThreshold: 50_000, batchApi: true },
};

beforeAll(async () => {
  await store.migrate();
});

beforeEach(() => {
  provider.embed.mockImplementation(async (inputs) => inputs.map(() => vector(1)));
  let counter = 0;
  provider.submitBatch.mockImplementation(async () => `${model}-provider-${(counter += 1)}`);
});

afterEach(async () => {
  vi.clearAllMocks();
  outcomes.clear();
  files.clear();
  await pool.query('DELETE FROM learnings WHERE repository = $1', [repository]);
  await pool.query('DELETE FROM embedding_batches WHERE model LIKE $1', [`${model}%`]);
});

afterAll(async () => {
  await pool.end();
});

/** Ids of this file's learnings among the learnings the queue fake received. */
function mine(ids: string[]) {
  const own = new Set(ids);
  return queue.enqueueEmbeds.mock.calls.flatMap(([learnings]) =>
    learnings.map(({ id }) => id).filter((id) => own.has(id)),
  );
}

it('embeds the current content of each version and ignores stale, archived, and unknown ones', async () => {
  const current = await create('Current');
  const revised = await create('Revised');
  const archived = await create('Archived');
  await store.update(revised.id, 1, { ...revised, title: 'Revised again' }, 'Edit', machine);
  await store.archive(
    archived.id,
    1,
    'Done',
    { harness: 'codex', model: 'Sol', sessionId: 's' },
    machine,
  );

  const written = await embedVersions(context, [
    { id: current.id, version: 1 },
    { id: revised.id, version: 1 },
    { id: archived.id, version: 1 },
    { id: randomUUID(), version: 1 },
  ]);

  expect(written).toBe(1);
  expect(provider.embed).toHaveBeenCalledOnce();
  expect(provider.embed.mock.calls[0]![0]).toEqual([embeddedText(current)]);
  const { rows } = await pool.query(
    `SELECT id, embedding_model AS model, embedding_input_hash = learning_content_hash(title, markdown) AS hashed
     FROM learnings WHERE repository = $1 AND embedding IS NOT NULL`,
    [repository],
  );
  expect(rows).toEqual([{ id: current.id, model, hashed: true }]);

  await expect(embedVersions(context, [{ id: revised.id, version: 1 }])).resolves.toBe(0);
  expect(provider.embed).toHaveBeenCalledOnce();
});

it('lets a provider failure reach the job so it can retry', async () => {
  const learning = await create('Retry');
  provider.embed.mockRejectedValue(new ProviderError('unavailable', 503));
  await expect(embedVersions(context, [{ id: learning.id, version: 1 }])).rejects.toMatchObject({
    status: 503,
  });
});

it('flags learnings that lack an embedding, were embedded by another model, or changed content', async () => {
  const missing = await create('Missing');
  const fresh = await create('Fresh');
  const otherModel = await create('Other model');
  const edited = await create('Edited');
  const reserved = await create('Reserved');
  const archived = await create('Archived');
  await embeddings.putEmbeddings(
    model,
    [fresh, edited].map(({ id }) => ({ id, version: 1, embedding: vector(1) })),
  );
  await embeddings.putEmbeddings('another-model', [
    { id: otherModel.id, version: 1, embedding: vector(1) },
  ]);
  await pool.query(
    "UPDATE learnings SET markdown = 'changed outside the version flow' WHERE id = $1",
    [edited.id],
  );
  await embeddings.reserveBatch(model, [{ id: reserved.id, version: 1 }]);
  await store.archive(
    archived.id,
    1,
    'Done',
    { harness: 'codex', model: 'Sol', sessionId: 's' },
    machine,
  );
  const ids = new Set([missing, fresh, otherModel, edited, reserved, archived].map(({ id }) => id));

  const page = await embeddings.sweepPage(sweepStart, 1000, model);

  expect(page.filter(({ id }) => ids.has(id)).map(({ id, stale }) => [id, stale])).toEqual(
    [
      [missing.id, true],
      [fresh.id, false],
      [otherModel.id, true],
      [edited.id, true],
      [reserved.id, false],
    ].toSorted(([a], [b]) => String(a).localeCompare(String(b))),
  );
});

it('queues per-item jobs for a small backlog and continues a full page after its last id', async () => {
  const first = await create('First');
  await create('Second');
  const [next] = (
    await pool.query<{ id: string }>(
      'SELECT id FROM learnings WHERE NOT archived AND repository = $2 AND id > $1 ORDER BY id LIMIT 1',
      [first.id, repository],
    )
  ).rows;

  const result = await sweepPage(
    { ...context, config: { sweepScan: 1, batchThreshold: 50_000, batchApi: true } },
    { run: 'run-1', after: first.id },
  );

  expect(result.batched).toBe(false);
  expect(queue.enqueueBatchSubmit).not.toHaveBeenCalled();
  expect(queue.enqueueSweepPage).toHaveBeenCalledWith('run-1', next!.id);

  queue.enqueueSweepPage.mockClear();
  const last = await sweepPage(context, {});
  expect(last.batched).toBe(false);
  expect(mine([first.id])).toEqual([first.id]);
  expect(queue.enqueueSweepPage).not.toHaveBeenCalled();
});

it('continues a new run with a generated id when the first page is full', async () => {
  await create('Anything');
  await sweepPage(
    { ...context, config: { sweepScan: 1, batchThreshold: 50_000, batchApi: true } },
    { after: null },
  );
  expect(queue.enqueueSweepPage).toHaveBeenCalledWith(
    expect.stringMatching(/^[\da-f-]{36}$/),
    expect.any(String),
  );
});

it('submits a backlog as one batch, never twice, and collects its results guarded by version', async () => {
  const one = await create('One');
  const two = await create('Two');
  const changed = await create('Changed');
  const ids = [one.id, two.id, changed.id];

  const result = await sweepPage(
    { ...context, config: { sweepScan: 1000, batchThreshold: 1, batchApi: true } },
    {},
  );
  expect(result.batched).toBe(true);
  expect(queue.enqueueEmbeds).not.toHaveBeenCalled();
  const batchId = queue.enqueueBatchSubmit.mock.calls[0]![0];

  // The reserved versions are skipped by the next sweep.
  const again = await embeddings.sweepPage(sweepStart, 1000, model);
  expect(again.filter(({ id }) => ids.includes(id)).map(({ stale }) => stale)).toEqual([
    false,
    false,
    false,
  ]);

  await store.update(changed.id, 1, { ...changed, title: 'Changed again' }, 'Edit', machine);
  await submitBatch(context, batchId);
  const requests = provider.submitBatch.mock.calls[0]![0];
  expect(requests.filter(({ customId }) => ids.some((id) => customId.startsWith(id)))).toEqual(
    [
      { customId: `${one.id}:1`, text: embeddedText(one) },
      { customId: `${two.id}:1`, text: embeddedText(two) },
    ].toSorted((a, b) => a.customId.localeCompare(b.customId)),
  );
  await submitBatch(context, batchId);
  await submitBatch(context, randomUUID());
  expect(provider.submitBatch).toHaveBeenCalledOnce();
  expect(provider.submitBatch.mock.calls[0]![1]).toBe(batchId);

  const providerId = `${model}-provider-1`;
  await pollBatches(context);
  const pending = await pool.query(
    'SELECT status, checked_at IS NOT NULL AS checked FROM embedding_batches WHERE id = $1',
    [batchId],
  );
  expect(pending.rows).toEqual([{ status: 'submitted', checked: true }]);

  outcomes.set(providerId, { state: 'completed', outputFileId: 'out-1', errorFileId: undefined });
  files.set('out-1', [
    { customId: `${one.id}:1`, embedding: vector(1) },
    { customId: `${two.id}:1`, embedding: vector(1) },
    { customId: `${changed.id}:1`, embedding: vector(1) },
    { customId: 'not-a-learning', embedding: vector(1) },
  ]);
  const info = vi.spyOn(console, 'info').mockImplementation(() => undefined);
  await pollBatches(context);
  expect(info).toHaveBeenCalledWith('Agent Learnings embedding batch completed', {
    batchId,
    reserved: 3,
    written: 2,
    rejected: 0,
  });
  expect(queue.enqueueEmbeds).toHaveBeenCalledWith([]);
  const stored = await pool.query(
    'SELECT id, embedding_model AS model FROM learnings WHERE repository = $1 AND embedding IS NOT NULL ORDER BY id',
    [repository],
  );
  expect(stored.rows).toEqual(
    [one, two].map(({ id }) => ({ id, model })).toSorted((a, b) => a.id.localeCompare(b.id)),
  );
  const resolved = await pool.query(
    `SELECT status, (SELECT count(*) FROM embedding_batch_items WHERE batch_id = $1) AS items
     FROM embedding_batches WHERE id = $1`,
    [batchId],
  );
  expect(resolved.rows).toEqual([{ status: 'completed', items: '0' }]);
});

it('resolves a batch whose reserved versions are all gone without calling the provider', async () => {
  const learning = await create('Gone');
  const batchId = await embeddings.reserveBatch(model, [{ id: learning.id, version: 1 }]);
  await store.update(learning.id, 1, { ...learning, title: 'Moved on' }, 'Edit', machine);
  await submitBatch(context, batchId);
  expect(provider.submitBatch).not.toHaveBeenCalled();
  await expect(embeddings.batch(batchId)).resolves.toEqual({ status: 'failed', model });
});

it('reports a batch submitted concurrently by another run', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const learning = await create('Raced');
  const batchId = await embeddings.reserveBatch(model, [{ id: learning.id, version: 1 }]);
  provider.submitBatch.mockImplementation(async () => {
    await pool.query(
      "UPDATE embedding_batches SET status = 'submitted', provider_batch_id = $2 WHERE id = $1",
      [batchId, `${model}-winner`],
    );
    return `${model}-loser`;
  });
  await submitBatch(context, batchId);
  expect(log).toHaveBeenCalledWith('Agent Learnings embedding batch submitted twice', {
    batchId,
    providerBatchId: `${model}-loser`,
  });
});

it('requeues the learnings of a failed batch and survives a failing status check', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const failing = await create('Failing');
  const broken = await create('Broken');
  const failedBatch = await embeddings.reserveBatch(model, [{ id: failing.id, version: 1 }]);
  const brokenBatch = await embeddings.reserveBatch(model, [{ id: broken.id, version: 1 }]);
  await embeddings.markSubmitted(failedBatch, `${model}-failed`);
  await embeddings.markSubmitted(brokenBatch, `${model}-broken`);
  outcomes.set(`${model}-failed`, { state: 'failed', reason: 'expired' });
  outcomes.set(`${model}-broken`, new ProviderError('unavailable', 503, 'req_9'));

  await pollBatches(context);

  expect(queue.enqueueEmbeds).toHaveBeenCalledWith([{ id: failing.id, version: 1 }]);
  expect(log).toHaveBeenCalledWith('Agent Learnings embedding batch did not complete', {
    batchId: failedBatch,
    reason: 'expired',
    requeued: 1,
  });
  expect(log).toHaveBeenCalledWith('Agent Learnings embedding batch check failed', {
    batchId: brokenBatch,
    name: 'ProviderError',
    status: 503,
    requestId: 'req_9',
  });
  await expect(embeddings.batch(failedBatch)).resolves.toEqual({ status: 'failed', model });
  const { rows } = await pool.query(
    'SELECT status, checked_at IS NOT NULL AS checked FROM embedding_batches WHERE id = $1',
    [brokenBatch],
  );
  expect(rows).toEqual([{ status: 'submitted', checked: true }]);
});

it('resubmits batches stuck before the provider and prunes old resolved batches', async () => {
  const learning = await create('Stuck');
  const stuck = await embeddings.reserveBatch(model, [{ id: learning.id, version: 1 }]);
  await pool.query(
    "UPDATE embedding_batches SET created_at = now() - interval '1 hour' WHERE id = $1",
    [stuck],
  );
  const old = await embeddings.reserveBatch(model, []);
  await embeddings.resolveBatch(old, 'failed');
  await pool.query(
    "UPDATE embedding_batches SET resolved_at = now() - interval '31 days' WHERE id = $1",
    [old],
  );

  await pollBatches(context);

  expect(queue.enqueueBatchSubmit).toHaveBeenCalledWith(stuck);
  await expect(embeddings.batch(old)).resolves.toBeNull();
  await expect(embeddings.batch(stuck)).resolves.toEqual({ status: 'pending', model });
});
