import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { afterAll, afterEach, beforeAll, expect, it } from 'vitest';
import { Store } from '../../server/store.mjs';

const connectionString = process.env.TEST_DATABASE_URL;
if (!connectionString) throw new Error('Set TEST_DATABASE_URL to a PostgreSQL 18 test database');

const pool = new Pool({ connectionString, connectionTimeoutMillis: 2000 });
const store = new Store(pool);
const repository = `test-usage/${randomUUID()}`;
const machine = `test-usage-${randomUUID()}`;
const source = { harness: 'codex', model: 'Sol', sessionId: 'usage' };
const never = { searchHits: 0, reads: 0, lastUsedAt: null };

const create = (title: string) =>
  store.create(
    {
      repository,
      paths: ['/'],
      title,
      description: `${title} summary`,
      markdown: `${title} body`,
      source,
      branch: null,
    },
    machine,
  );
const today = async () =>
  (
    await pool.query<{ day: string }>(
      "SELECT to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day",
    )
  ).rows[0]!.day;

beforeAll(async () => {
  await store.migrate();
});

afterEach(async () => {
  await pool.query('DELETE FROM learnings WHERE repository = $1', [repository]);
});

afterAll(async () => {
  await pool.end();
});

it('starts at zero on every read of a new learning', async () => {
  const created = await create('Fresh');
  expect(created.usage).toEqual(never);
  expect((await store.get(created.id))?.usage).toEqual(never);
  const [revision] = await store.history(created.id);
  expect(revision?.usage).toEqual(never);
});

it('counts reads and search hits per learning with one statement per request', async () => {
  const [first, second, untouched] = await Promise.all([
    create('First'),
    create('Second'),
    create('Untouched'),
  ]);
  await store.recordUsage('search', [first.id, second.id]);
  await store.recordUsage('search', [first.id]);
  await store.recordUsage('read', [first.id]);
  await store.recordUsage('read', [randomUUID()]);

  const day = await today();
  expect((await store.get(first.id))?.usage).toEqual({
    searchHits: 2,
    reads: 1,
    lastUsedAt: day,
  });
  expect((await store.get(second.id))?.usage).toEqual({
    searchHits: 1,
    reads: 0,
    lastUsedAt: day,
  });
  expect((await store.get(untouched.id))?.usage).toEqual(never);
  const { rows } = await pool.query(
    'SELECT count(*)::int AS buckets FROM learning_usage_daily WHERE learning_id = $1',
    [first.id],
  );
  expect(rows).toEqual([{ buckets: 1 }]);
});

it('totals daily buckets and reports the most recent day', async () => {
  const learning = await create('Over days');
  // A bucket from a past day cannot be created through the API, so it is inserted directly.
  await pool.query(
    `INSERT INTO learning_usage_daily (learning_id, day, search_hits, reads)
     VALUES ($1, '2020-01-02', 5, 3), ($1, '2020-01-03', 1, 0)`,
    [learning.id],
  );
  expect((await store.get(learning.id))?.usage).toEqual({
    searchHits: 6,
    reads: 3,
    lastUsedAt: '2020-01-03',
  });
  await store.recordUsage('read', [learning.id]);
  expect((await store.get(learning.id))?.usage).toEqual({
    searchHits: 6,
    reads: 4,
    lastUsedAt: await today(),
  });
});

it('returns usage on search results, revisions, and archived learnings', async () => {
  const learning = await create('Findable');
  await store.recordUsage('search', [learning.id]);

  const { results } = await store.search({ repository, textSearch: 'Findable' });
  expect(results.map(({ usage }) => usage.searchHits)).toEqual([1]);

  const revised = await store.update(
    learning.id,
    1,
    {
      repository,
      paths: ['/'],
      title: 'Findable',
      description: 'Findable summary',
      markdown: 'changed',
      source,
      branch: null,
    },
    'Edit',
    machine,
  );
  expect(revised?.usage.searchHits).toBe(1);
  const history = await store.history(learning.id);
  expect(history.map(({ usage }) => usage.searchHits)).toEqual([1, 1]);

  const archived = await store.archive(learning.id, 2, 'Done', source, machine);
  expect(archived?.usage.searchHits).toBe(1);
});
