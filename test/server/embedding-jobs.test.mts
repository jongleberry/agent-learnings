import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { embedVersions, sweepPage } from '../../server/embedding-jobs.mjs';
import type { JobContext } from '../../server/embedding-jobs.mjs';
import { EmbeddingStore, sweepStart } from '../../server/embedding-store.mjs';
import { ProviderError } from '../../server/embeddings.mjs';
import type { EmbeddingProvider } from '../../server/embeddings.mjs';
import { Store } from '../../server/store.mjs';
import { ScopedEmbeddingStore } from './scoped-embedding-store.mjs';

const connectionString = process.env.TEST_DATABASE_URL;
if (!connectionString) throw new Error('Set TEST_DATABASE_URL to a PostgreSQL 18 test database');

const pool = new Pool({ connectionString, connectionTimeoutMillis: 2000 });
const store = new Store(pool);
const embeddings = new EmbeddingStore(pool, 'openai');
// A model name no other run uses, so this file's embeddings are identifiable.
const model = `test-model-${randomUUID()}`;
const repository = `test-jobs/${randomUUID()}`;
const machine = `test-jobs-${randomUUID()}`;
// Sweeps this file's learnings only, so another file's fixtures are never queued here.
const scoped = new ScopedEmbeddingStore(pool, repository);

const vector = (first: number) => Array.from({ length: 1536 }, (_, index) => (index ? 0 : first));

async function create(title: string) {
  return store.create(
    {
      repository,
      paths: ['/'],
      title,
      description: `${title} summary`,
      markdown: `${title} body`,
      source: { harness: 'codex', model: 'Sol', sessionId: 'jobs' },
      branch: null,
    },
    machine,
  );
}

/** The text the worker embeds for a learning: title, description, and Markdown, one per line. */
const embeddedText = (learning: { title: string; description: string; markdown: string }) =>
  `${learning.title}\n${learning.description}\n${learning.markdown}`;
const provider = {
  model,
  embed: vi.fn<EmbeddingProvider['embed']>(),
} satisfies EmbeddingProvider;
const queue = {
  enqueueEmbeds: vi.fn<JobContext['queue']['enqueueEmbeds']>().mockResolvedValue(undefined),
  enqueueSweepPage: vi.fn<JobContext['queue']['enqueueSweepPage']>().mockResolvedValue(undefined),
};
const context: JobContext = {
  store: scoped,
  provider,
  queue,
  config: { sweepScan: 1000, tokensPerMinute: 500_000 },
};

beforeAll(async () => {
  await store.migrate();
});

beforeEach(() => {
  provider.embed.mockImplementation(async (inputs) => inputs.map(() => vector(1)));
});

afterEach(async () => {
  vi.clearAllMocks();
  await pool.query('DELETE FROM learnings WHERE repository = $1', [repository]);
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
    `SELECT id, openai_embedding_model AS model, openai_embedding_input_hash = learning_content_hash(title, description, markdown) AS hashed
     FROM learnings WHERE repository = $1 AND openai_embedding IS NOT NULL`,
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
  await store.archive(
    archived.id,
    1,
    'Done',
    { harness: 'codex', model: 'Sol', sessionId: 's' },
    machine,
  );
  const ids = new Set([missing, fresh, otherModel, edited, archived].map(({ id }) => id));

  const page = await embeddings.sweepPage(sweepStart, 1000, model);

  expect(page.filter(({ id }) => ids.has(id)).map(({ id, stale }) => [id, stale])).toEqual(
    [
      [missing.id, true],
      [fresh.id, false],
      [otherModel.id, true],
      [edited.id, true],
    ].toSorted(([a], [b]) => String(a).localeCompare(String(b))),
  );
});

it('queues per-item jobs for stale learnings and continues a full page after its last id', async () => {
  const first = await create('First');
  await create('Second');
  const [next] = (
    await pool.query<{ id: string }>(
      'SELECT id FROM learnings WHERE NOT archived AND repository = $2 AND id > $1 ORDER BY id LIMIT 1',
      [first.id, repository],
    )
  ).rows;

  const result = await sweepPage(
    { ...context, config: { sweepScan: 1, tokensPerMinute: 500_000 } },
    { run: 'run-1', after: first.id },
  );

  expect(result.stale).toBe(1);
  expect(queue.enqueueSweepPage).toHaveBeenCalledWith('run-1', next!.id);

  queue.enqueueSweepPage.mockClear();
  await sweepPage(context, {});
  expect(mine([first.id])).toEqual([first.id]);
  expect(queue.enqueueSweepPage).not.toHaveBeenCalled();
});

it('continues a new run with a generated id when the first page is full', async () => {
  await create('Anything');
  await sweepPage(
    { ...context, config: { sweepScan: 1, tokensPerMinute: 500_000 } },
    { after: null },
  );
  expect(queue.enqueueSweepPage).toHaveBeenCalledWith(
    expect.stringMatching(/^[\da-f-]{36}$/),
    expect.any(String),
  );
});

it("keeps each provider's vectors when the other provider embeds the learning", async () => {
  const learning = await create('Both providers');
  const gemini = new EmbeddingStore(pool, 'gemini');
  const geminiModel = `gemini-${model}`;
  await embeddings.putEmbeddings(model, [{ id: learning.id, version: 1, embedding: vector(1) }]);
  // Switching to Gemini flags the learning for Gemini only: its OpenAI vector stays put.
  expect(
    (await gemini.sweepPage(sweepStart, 1000, geminiModel)).find(({ id }) => id === learning.id),
  ).toMatchObject({ stale: true });
  await gemini.putEmbeddings(geminiModel, [{ id: learning.id, version: 1, embedding: vector(2) }]);

  const { rows } = await pool.query(
    `SELECT openai_embedding_model, gemini_embedding_model FROM learnings WHERE id = $1`,
    [learning.id],
  );
  expect(rows).toEqual([{ openai_embedding_model: model, gemini_embedding_model: geminiModel }]);
  // Switching back finds the OpenAI vector still current, so nothing is re-embedded.
  for (const [providerStore, current] of [
    [embeddings, model],
    [gemini, geminiModel],
  ] as const) {
    // oxlint-disable-next-line no-await-in-loop -- two providers, checked in turn
    const page = await providerStore.sweepPage(sweepStart, 1000, current);
    expect(page.find(({ id }) => id === learning.id)).toMatchObject({ stale: false });
  }
});
