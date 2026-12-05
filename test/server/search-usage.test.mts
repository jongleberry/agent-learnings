import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { Store } from '../../server/store.mjs';
import type { SearchFilters } from '../../server/store.mjs';
import { searchPage } from '../../server/search-page.mjs';
import { searchSchema } from '../../shared/search-contract.mjs';

const connectionString = process.env.TEST_DATABASE_URL;
if (!connectionString) throw new Error('Set TEST_DATABASE_URL to a PostgreSQL 18 test database');

const pool = new Pool({ connectionString, connectionTimeoutMillis: 2000 });
const store = new Store(pool);
const machine = `test-search-usage-${randomUUID()}`;
const source = { harness: 'codex', model: 'Sol', sessionId: 'search-usage' } as const;
const repository = `test-search-usage/${randomUUID()}`;

/** Saves a learning with a fixed save time and daily usage rows of [day, searchHits, reads]. */
async function seed(title: string, savedDay: number, usage: [string, number, number][] = []) {
  const learning = await store.create(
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
  await pool.query('UPDATE learnings SET updated_at = $2 WHERE id = $1', [
    learning.id,
    `2026-10-${String(savedDay).padStart(2, '0')}T00:00:00Z`,
  ]);
  for (const [day, hits, reads] of usage)
    // oxlint-disable-next-line no-await-in-loop -- rows are few and independent
    await pool.query(
      'INSERT INTO learning_usage_daily (learning_id, day, search_hits, reads) VALUES ($1, $2, $3, $4)',
      [learning.id, day, hits, reads],
    );
  return learning;
}

let tied: string[] = [];

beforeAll(async () => {
  await store.migrate();
  await seed('Never2', 2);
  await seed('Never1', 1);
  const tieA = await seed('TieA', 3);
  const tieB = await seed('TieB', 3);
  // Same uses, last used day and save time: only the id (descending) separates them.
  tied = tieA.id > tieB.id ? ['TieA', 'TieB'] : ['TieB', 'TieA'];
  await seed('OneOld', 4, [['2026-11-01', 1, 0]]);
  await seed('OneOldLater', 5, [['2026-11-01', 0, 1]]);
  await seed('OneNew', 1, [['2026-11-20', 1, 0]]);
  await seed('Heavy', 1, [
    ['2026-10-01', 1, 0],
    ['2026-12-01', 1, 1],
  ]);
  await seed('ReadsOnly', 2, [['2026-12-02', 0, 5]]);
});

afterAll(async () => {
  await pool.query('DELETE FROM learnings WHERE repository = $1', [repository]);
  await pool.end();
});

const titles = async (filters: Partial<SearchFilters> = {}) =>
  (await store.search({ repository, limit: 50, ...filters })).results.map(({ title }) => title);
const sorted = async (filters: Partial<SearchFilters>) => (await titles(filters)).toSorted();

test('unusedSince keeps learnings with no use on or after that UTC day', async () => {
  expect(await sorted({ unusedSince: '2026-11-21' })).toEqual(
    ['Never1', 'Never2', 'OneNew', 'OneOld', 'OneOldLater', ...tied].toSorted(),
  );
  expect(await sorted({ unusedSince: '2026-11-20' })).toEqual(
    ['Never1', 'Never2', 'OneOld', 'OneOldLater', ...tied].toSorted(),
  );
  expect(await sorted({ unusedSince: '2026-01-01' })).toEqual(
    ['Never1', 'Never2', ...tied].toSorted(),
  );
});

test('maxSearchHits and maxReads bound the all-time totals', async () => {
  expect(await sorted({ maxSearchHits: 0 })).toEqual(
    ['Never1', 'Never2', 'OneOldLater', 'ReadsOnly', ...tied].toSorted(),
  );
  expect(await sorted({ maxReads: 0 })).toEqual(
    ['Never1', 'Never2', 'OneNew', 'OneOld', ...tied].toSorted(),
  );
  expect(await sorted({ maxSearchHits: 1 })).not.toContain('Heavy');
  expect(await sorted({ maxSearchHits: 1 })).toHaveLength(8);
  expect(await sorted({ maxSearchHits: 0, maxReads: 0 })).toEqual(
    ['Never1', 'Never2', ...tied].toSorted(),
  );
});

test('usage filters combine with each other and with other filters', async () => {
  const filters = { maxSearchHits: 0, unusedSince: '2026-12-01' };
  expect(await titles({ ...filters, textSearch: 'Never1' })).toEqual(['Never1']);
  expect(await titles({ ...filters, contains: ['ReadsOnly'] })).toEqual([]);
  expect(await sorted(filters)).toEqual(['Never1', 'Never2', 'OneOldLater', ...tied].toSorted());
});

test('leastUsed orders by uses, last use, save time, then id', async () => {
  expect(await titles({ order: 'leastUsed' })).toEqual([
    'Never1',
    'Never2',
    ...tied,
    'OneOld',
    'OneOldLater',
    'OneNew',
    'Heavy',
    'ReadsOnly',
  ]);
  // textSearch filters but does not rank.
  expect(await titles({ order: 'leastUsed', textSearch: 'Heavy' })).toEqual(['Heavy']);
  expect(await titles({ order: 'leastUsed', maxSearchHits: 0 })).toEqual([
    'Never1',
    'Never2',
    ...tied,
    'OneOldLater',
    'ReadsOnly',
  ]);
});

test('pages through the leastUsed order across ties with a cursor', async () => {
  const filters = searchSchema.parse({ repository, order: 'leastUsed', limit: 2 });
  const everything = await store.search({ ...filters, limit: 50 });
  expect(everything.next).toBeNull();
  const expected = everything.results.map(({ id }) => id);
  expect(expected).toHaveLength(9);

  const seen: string[] = [];
  let cursor: string | undefined;
  let pages = 0;
  do {
    // oxlint-disable-next-line no-await-in-loop -- each page starts after the previous one
    const page = await searchPage(store, undefined, { ...filters, cursor });
    expect(page.ranking).toEqual([]);
    seen.push(...page.results.map(({ id }) => id));
    cursor = page.nextCursor ?? undefined;
    pages += 1;
  } while (cursor);
  expect(pages).toBe(5);
  expect(seen).toEqual(expected);

  // The cursor belongs to its filters, usage filters included.
  const first = await searchPage(store, undefined, filters);
  await expect(
    searchPage(store, undefined, { ...filters, maxReads: 0, cursor: first.nextCursor! }),
  ).rejects.toMatchObject({ status: 400 });
});
