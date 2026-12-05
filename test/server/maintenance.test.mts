import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { afterAll, beforeAll, expect, test } from 'vitest';
import type { LearningInput } from '../../shared/contracts.mjs';
import type { StalePathsInput } from '../../shared/maintenance-contracts.mjs';
import { Store } from '../../server/store.mjs';

const connectionString = process.env.TEST_DATABASE_URL;
if (!connectionString) throw new Error('Set TEST_DATABASE_URL to a PostgreSQL 18 test database');

const pool = new Pool({ connectionString, connectionTimeoutMillis: 2000 });
const store = new Store(pool);
const machine = `test-maintenance-${randomUUID()}`;
const source = { harness: 'codex', model: 'Sol', sessionId: 'maintenance' } as const;

beforeAll(async () => {
  await store.migrate();
});
afterAll(async () => {
  await pool.end();
});

interface Context {
  repository: string;
  add: (title: string, paths: string[], extra?: Partial<LearningInput>) => Promise<string>;
  archive: (id: string) => Promise<void>;
}

/** Each test gets its own repository, removed afterwards. */
const maintenanceTest = test.extend<Context>({
  // oxlint-disable-next-line no-empty-pattern -- Vitest fixtures take their dependencies first.
  repository: async ({}, use) => {
    const repository = `test-maintenance/${randomUUID()}`;
    try {
      await use(repository);
    } finally {
      await pool.query('DELETE FROM learnings WHERE repository = $1', [repository]);
    }
  },
  add: async ({ repository }, use) => {
    await use(async (title, paths, extra = {}) => {
      const learning = await store.create(
        {
          repository,
          paths,
          title,
          description: `${title} summary`,
          markdown: `${title} body`,
          source,
          branch: null,
          ...extra,
        },
        machine,
      );
      return learning.id;
    });
  },
  // oxlint-disable-next-line no-empty-pattern -- Vitest fixtures take their dependencies first.
  archive: async ({}, use) => {
    await use(async (id) => {
      await pool.query('UPDATE learnings SET archived = true WHERE id = $1', [id]);
    });
  },
});

const files = [
  '/src/a.ts',
  '/src/deep/b.ts',
  '/src/deep/b.test.ts',
  '/server/sql/one.sql',
  '/README.md',
];
const stale = (repository: string, branches: StalePathsInput['branches'] = [null]) =>
  store.stalePaths({ repository, files, branches });

const age = (id: string, days: number) =>
  pool.query('UPDATE learnings SET updated_at = now() - make_interval(days => $2) WHERE id = $1', [
    id,
    days,
  ]);

maintenanceTest('stale paths: file, folder, glob, and root scopes', async ({ repository, add }) => {
  await add('live file', ['/src/a.ts']);
  await add('live folder', ['/src/deep/']);
  await add('live glob', ['/**/*.test.ts']);
  await add('live sql glob', ['/server/sql/*.sql']);
  await add('live root', ['/']);
  await add('stale file', ['/src/gone.ts']);
  await add('stale folder', ['/old/']);
  await add('stale glob', ['/server/sql/*.json']);
  await add('stale sibling glob', ['/src/*.test.ts']);
  await add('file is not a folder', ['/src/a.ts/']);
  const results = await stale(repository);
  expect(results.map((row) => row.title).toSorted()).toEqual([
    'file is not a folder',
    'stale file',
    'stale folder',
    'stale glob',
    'stale sibling glob',
  ]);
  expect(results.every((row) => row.allStale)).toBe(true);
});

maintenanceTest(
  'stale paths: a partially stale row names its stale scopes',
  async ({ repository, add }) => {
    await add('mixed', ['/src/a.ts', '/src/gone.ts', '/old/', '/']);
    await add('all stale', ['/x.ts', '/y.ts']);
    await add('clean', ['/src/a.ts', '/README.md']);
    const results = await stale(repository);
    expect(
      results.map(({ title, allStale, staleScopes }) => ({ title, allStale, staleScopes })),
    ).toEqual([
      { title: 'all stale', allStale: true, staleScopes: ['/x.ts', '/y.ts'] },
      { title: 'mixed', allStale: false, staleScopes: ['/src/gone.ts', '/old/'] },
    ]);
    expect(results[0]).toMatchObject({
      repository,
      paths: ['/x.ts', '/y.ts'],
      usage: { searchHits: 0, reads: 0, lastUsedAt: null },
    });
  },
);

maintenanceTest(
  'stale paths: all-stale first, then least recently updated',
  async ({ repository, add }) => {
    const partial = await add('partial old', ['/src/a.ts', '/x.ts']);
    const newer = await add('stale newer', ['/y.ts']);
    const older = await add('stale older', ['/z.ts']);
    await age(older, 2);
    await age(partial, 3);
    expect((await stale(repository)).map((row) => row.id)).toEqual([older, newer, partial]);
  },
);

maintenanceTest(
  'stale paths: branches filter, archived learnings, other repositories',
  async ({ repository, add, archive }) => {
    const main = await add('main', ['/x.ts']);
    const feature = await add('feature', ['/x.ts'], { branch: 'feat/a' });
    const other = await add('other', ['/x.ts'], { branch: 'feat/b' });
    await archive(await add('archived', ['/x.ts']));
    const ids = async (branches: StalePathsInput['branches']) =>
      (await stale(repository, branches)).map((row) => row.id).toSorted();
    expect(await ids([null])).toEqual([main]);
    expect(await ids([null, 'feat/a'])).toEqual([main, feature].toSorted());
    expect(await ids(['feat/b'])).toEqual([other]);
    expect(await ids('*')).toEqual([main, feature, other].toSorted());
    expect(await stale(`${repository}-none`)).toEqual([]);
  },
);

maintenanceTest(
  'overview: counts folders by the scope rules, once per learning',
  async ({ repository, add }) => {
    await add('file', ['/src/deep/b.ts']);
    await add('folder', ['/src/deep/']);
    await add('glob', ['/src/deep/*.test.ts']);
    await add('glob above', ['/**/*.test.ts']);
    await add('root', ['/']);
    await add('two folders', ['/src/a.ts', '/server/sql/one.sql']);
    await add('same folder twice', ['/src/x.ts', '/src/y.ts', '/src/']);
    await add('cut', ['/a/b/c/d.ts', '/a/b/e/']);
    const overview = await store.overview({ repository, branches: [null], depth: 2 });
    expect(overview.active).toBe(8);
    expect(overview.folders).toEqual([
      { folder: '/src/deep/', count: 3 },
      { folder: '/', count: 2 },
      { folder: '/src/', count: 2 },
      { folder: '/a/b/', count: 1 },
      { folder: '/server/sql/', count: 1 },
    ]);
  },
);

maintenanceTest(
  'overview: depth cuts folders to that many segments',
  async ({ repository, add }) => {
    await add('deep', ['/a/b/c/d.ts']);
    await add('shallow file', ['/a/f.ts']);
    const folders = async (depth: number) =>
      (await store.overview({ repository, branches: [null], depth })).folders;
    expect(await folders(1)).toEqual([{ folder: '/a/', count: 2 }]);
    expect(await folders(2)).toEqual([
      { folder: '/a/', count: 1 },
      { folder: '/a/b/', count: 1 },
    ]);
    expect(await folders(3)).toEqual([
      { folder: '/a/', count: 1 },
      { folder: '/a/b/c/', count: 1 },
    ]);
    expect(await folders(10)).toEqual(await folders(3));
  },
);

maintenanceTest(
  'overview: archived, per-branch, and empty counts',
  async ({ repository, add, archive }) => {
    const empty = { active: 0, archived: 0, byBranch: [], folders: [] };
    expect(await store.overview({ repository, branches: [null], depth: 2 })).toEqual(empty);
    await add('main', ['/a.ts']);
    await add('feature', ['/b/c.ts'], { branch: 'feat/a' });
    await add('feature two', ['/b/c.ts'], { branch: 'feat/a' });
    await archive(await add('archived', ['/z/y.ts']));
    expect(await store.overview({ repository, branches: [null], depth: 2 })).toEqual({
      active: 1,
      archived: 1,
      byBranch: [{ branch: null, active: 1 }],
      folders: [{ folder: '/', count: 1 }],
    });
    expect(await store.overview({ repository, branches: '*', depth: 2 })).toEqual({
      active: 3,
      archived: 1,
      byBranch: [
        { branch: null, active: 1 },
        { branch: 'feat/a', active: 2 },
      ],
      folders: [
        { folder: '/b/', count: 2 },
        { folder: '/', count: 1 },
      ],
    });
  },
);
