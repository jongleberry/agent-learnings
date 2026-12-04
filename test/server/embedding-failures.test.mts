import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { embedVersions } from '../../server/embedding-jobs.mjs';
import type { JobContext } from '../../server/embedding-jobs.mjs';
import { sweepStart } from '../../server/embedding-store.mjs';
import { ProviderError } from '../../server/embeddings.mjs';
import { RateLimiter, rateLimited } from '../../server/rate-limiter.mjs';
import type { EmbeddingProvider } from '../../server/embeddings.mjs';
import { Store } from '../../server/store.mjs';
import { ScopedEmbeddingStore } from './scoped-embedding-store.mjs';

const connectionString = process.env.TEST_DATABASE_URL;
if (!connectionString) throw new Error('Set TEST_DATABASE_URL to a PostgreSQL 18 test database');

const pool = new Pool({ connectionString, connectionTimeoutMillis: 2000 });
const store = new Store(pool);
const model = `test-failures-model-${randomUUID()}`;
const repository = `test-failures/${randomUUID()}`;
const machine = `test-failures-${randomUUID()}`;
const embeddings = new ScopedEmbeddingStore(pool, repository);
const vector = (first: number) => Array.from({ length: 1536 }, (_, index) => (index ? 0 : first));

const provider = {
  model,
  embed: vi.fn<EmbeddingProvider['embed']>(),
} satisfies EmbeddingProvider;
const queue = {
  enqueueEmbeds: vi.fn<JobContext['queue']['enqueueEmbeds']>().mockResolvedValue(undefined),
  enqueueSweepPage: vi.fn<JobContext['queue']['enqueueSweepPage']>().mockResolvedValue(undefined),
};
const context: JobContext = {
  store: embeddings,
  provider,
  queue,
  config: { sweepScan: 1000, tokensPerMinute: 500_000 },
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

beforeAll(async () => {
  await store.migrate();
});

beforeEach(() => {
  provider.embed.mockImplementation(async (inputs) => inputs.map(() => vector(1)));
});

afterEach(async () => {
  vi.clearAllMocks();
  vi.restoreAllMocks();
  await pool.query('DELETE FROM learnings WHERE repository = $1', [repository]);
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

it('saves each request before sending the next, so a later failure costs no repeat', async () => {
  const first = await create('First');
  const second = await create('Second');
  // Each learning alone fits a 10-token budget; both together do not, so they go as two requests.
  const small = { ...context, config: { ...context.config, tokensPerMinute: 10 } };
  provider.embed
    .mockImplementationOnce(async (inputs) => inputs.map(() => vector(1)))
    .mockRejectedValueOnce(new ProviderError('unavailable', 503));
  const versions = [first, second].map(({ id }) => ({ id, version: 1 }));
  await expect(embedVersions(small, versions)).rejects.toThrow('unavailable');
  expect(await embeddedIds()).toEqual([first.id]);

  provider.embed.mockClear();
  await embedVersions(small, versions);
  expect(provider.embed.mock.calls.map(([inputs]) => inputs)).toEqual([['Second\nSecond body']]);
});

it('sends only unfinished inputs when a job retries after a partial write', async () => {
  const done = await create('Done');
  const pending = await create('Pending');
  await embeddings.putEmbeddings(model, [{ id: done.id, version: 1, embedding: vector(1) }]);

  await embedVersions(context, [
    { id: done.id, version: 1 },
    { id: pending.id, version: 1 },
  ]);

  expect(provider.embed.mock.calls.map(([inputs]) => inputs)).toEqual([['Pending\nPending body']]);
  expect(await embeddedIds()).toEqual([done.id, pending.id].toSorted());
});

it('waits for a separate permit before each one-input retry after a rejection', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const first = await create('First');
  const second = await create('Second');
  const events: string[] = [];
  const limiter = new RateLimiter({ requestsPerMinute: 100, tokensPerMinute: 1_000_000 });
  const acquire = limiter.acquire.bind(limiter);
  vi.spyOn(limiter, 'acquire').mockImplementation(async (tokens) => {
    events.push('permit');
    return acquire(tokens);
  });
  provider.embed.mockImplementation(async (inputs) => {
    events.push(`send ${inputs.length}`);
    if (inputs.length > 1) throw new ProviderError('one input is invalid', 400);
    return inputs.map(() => vector(1));
  });

  await embedVersions({ ...context, provider: rateLimited(provider, limiter) }, [
    { id: first.id, version: 1 },
    { id: second.id, version: 1 },
  ]);

  expect(events).toEqual(['permit', 'send 2', 'permit', 'send 1', 'permit', 'send 1']);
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
