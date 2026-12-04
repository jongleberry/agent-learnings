import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { searchSchema, type LearningInput } from '../../shared/contracts.mjs';
import { Store } from '../../server/store.mjs';

const connectionString = process.env.TEST_DATABASE_URL;
if (!connectionString) throw new Error('Set TEST_DATABASE_URL to a PostgreSQL 18 test database');

const pool = new Pool({ connectionString, connectionTimeoutMillis: 2000 });
const store = new Store(pool);
const machine = `test-exact-${randomUUID()}`;
const source = { harness: 'codex', model: 'Sol', sessionId: 'exact' } as const;

beforeAll(async () => {
  await store.migrate();
});

afterAll(async () => {
  await pool.end();
});

/** Each test gets its own repository, removed afterwards. */
function exactTest(name: string, body: (context: Context) => Promise<void>) {
  test(name, async () => {
    const repository = `test-exact/${randomUUID()}`;
    const add = (overrides: Partial<LearningInput>) =>
      store.create(
        { repository, paths: [], title: 'Lesson', markdown: 'Body.', source, ...overrides },
        machine,
      );
    const exact = async (query: string, paths?: string[]) =>
      (await store.search({ repository, mode: 'exact', query, paths, limit: 10 })).map(
        ({ title }) => title,
      );
    try {
      await body({ repository, add, exact });
    } finally {
      await pool.query('DELETE FROM learnings WHERE repository = $1', [repository]);
    }
  });
}

interface Context {
  repository: string;
  add: (overrides: Partial<LearningInput>) => ReturnType<Store['create']>;
  exact: (query: string, paths?: string[]) => Promise<string[]>;
}

exactTest('matches literals that text search misses', async ({ repository, add, exact }) => {
  await add({ title: 'Retry guard', markdown: 'Fails with idempotency_key_mismatch on replay.' });
  await add({ title: 'Sharding', markdown: 'Run vitest with --shard 1/3 in CI.' });
  expect(await exact('idempotency_key_mismatch')).toEqual(['Retry guard']);
  expect(await exact('--shard')).toEqual(['Sharding']);
  expect(await exact('IDEMPOTENCY_KEY')).toEqual(['Retry guard']);
  const text = (query: string) => store.search({ repository, mode: 'text', query, limit: 10 });
  expect(await text('key_mism')).toEqual([]);
  expect(await exact('key_mism')).toEqual(['Retry guard']);
});

exactTest('treats percent, underscore and backslash literally', async ({ add, exact }) => {
  await add({ title: 'Wild', markdown: 'Discount is 50% off at C:\\temp and a_b.' });
  await add({ title: 'Plain', markdown: 'Discount is 505 off at CXtemp and axb.' });
  expect(await exact('50%')).toEqual(['Wild']);
  expect(await exact('a_b')).toEqual(['Wild']);
  expect(await exact('C:\\temp')).toEqual(['Wild']);
  expect(await exact('%%%')).toEqual([]);
});

exactTest('ranks titles first, then matched paths, then recency', async ({ add, exact }) => {
  const marker = 'zebra-token';
  const old = await add({ title: 'Body hit old', markdown: marker, paths: ['a/'] });
  await add({ title: 'Body hit paths', markdown: marker, paths: ['src/x.ts', 'src/'] });
  await add({ title: `Title ${marker}`, markdown: 'Nothing.' });
  const stamped = await add({ title: 'Body hit new', markdown: marker, paths: ['a/'] });
  expect(await exact(marker)).toEqual([
    `Title ${marker}`,
    'Body hit new',
    'Body hit paths',
    'Body hit old',
  ]);
  await pool.query("UPDATE learnings SET updated_at = now() - interval '1 day' WHERE id = $1", [
    old.id,
  ]);
  await pool.query('UPDATE learnings SET updated_at = NULL WHERE id = $1', [stamped.id]);
  expect(await exact(marker, ['src/x.ts', 'src/'])).toEqual([`Title ${marker}`, 'Body hit paths']);
  expect(await exact(marker)).toEqual([
    `Title ${marker}`,
    'Body hit paths',
    'Body hit old',
    'Body hit new',
  ]);
  // The newest hit matches one path, an older one matches two: path count outranks recency.
  await add({ title: 'Body hit one path', markdown: marker, paths: ['src/'] });
  expect(await exact(marker, ['src/x.ts', 'src/'])).toEqual([
    `Title ${marker}`,
    'Body hit paths',
    'Body hit one path',
  ]);
});

exactTest('keeps leading and trailing spaces in an exact query', async ({ add, exact }) => {
  await add({ title: 'Flag alone', markdown: 'Pass --shard 1/3 to split.' });
  await add({ title: 'Longer flag', markdown: 'Pass --shard-count to size.' });
  expect(await exact(' --shard ')).toEqual(['Flag alone']);
});

exactTest('skips archived learnings and keeps repository-wide ones', async ({ add, exact }) => {
  const gone = await add({ title: 'Gone', markdown: 'archived-needle', paths: ['q/'] });
  await add({ title: 'Wide', markdown: 'archived-needle' });
  await store.archive(gone.id, gone.version, 'done', source, machine);
  // Both are eligible under this path filter, so only the archive check can exclude `Gone`.
  expect(await exact('archived-needle', ['q/file.ts'])).toEqual(['Wide']);
});

test('the trigram indexes back a substring match', async () => {
  const schema = `voucha_tmp_exact_${randomUUID().replaceAll('-', '')}`;
  await pool.query(`CREATE SCHEMA ${schema}`);
  const scratch = new Pool({
    connectionString,
    options: `-c search_path=${schema},public`,
  });
  try {
    await new Store(scratch).migrate();
    await scratch.query(
      `INSERT INTO learnings (repository, paths, title, markdown, source, machine)
       SELECT 'r', '{}', md5(n::text), md5((n + 1)::text) || ' ' || md5((n + 2)::text), '{}', 'm'
       FROM generate_series(1, 5000) AS n`,
    );
    await scratch.query('VACUUM ANALYZE learnings');
    const { rows } = await scratch.query<{ 'QUERY PLAN': string }>(
      "EXPLAIN SELECT id FROM learnings WHERE NOT archived AND (title ILIKE '%abcde%' OR markdown ILIKE '%abcde%')",
    );
    const plan = rows.map((row) => row['QUERY PLAN']).join('\n');
    expect(plan).toContain('learnings_active_title_trgm_idx');
    expect(plan).toContain('learnings_active_markdown_trgm_idx');
  } finally {
    await scratch.end();
    await pool.query(`DROP SCHEMA ${schema} CASCADE`);
  }
});

test('the contract rejects an exact query under 3 characters', () => {
  const base = { repository: 'a/b', mode: 'exact' } as const;
  expect(searchSchema.safeParse({ ...base, query: 'ab' }).success).toBe(false);
  expect(searchSchema.safeParse({ ...base, query: 'abc' }).success).toBe(true);
  expect(searchSchema.safeParse(base).success).toBe(false);
  expect(searchSchema.safeParse({ ...base, mode: 'text', query: 'ab' }).success).toBe(true);
  // Characters, not UTF-16 code units: an emoji is one character.
  expect(searchSchema.safeParse({ ...base, query: '😀x' }).success).toBe(false);
  // Spaces count toward an exact query and are kept, but a blank query is no query.
  expect(searchSchema.parse({ ...base, query: ' -- ' }).query).toBe(' -- ');
  expect(searchSchema.safeParse({ ...base, query: '   ' }).success).toBe(false);
});
