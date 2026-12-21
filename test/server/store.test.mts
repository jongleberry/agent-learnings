import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { afterAll, beforeAll, expect, test, vi } from 'vitest';
import type { LearningInput, Source } from '../../shared/contracts.mjs';
import { Store } from '../../server/store.mjs';

const connectionString = process.env.TEST_DATABASE_URL;
if (!connectionString) throw new Error('Set TEST_DATABASE_URL to a PostgreSQL 18 test database');

const pool = new Pool({ connectionString, connectionTimeoutMillis: 2000 });
const store = new Store(pool);

beforeAll(async () => {
  await Promise.all([store.migrate(), store.migrate()]);
});

afterAll(async () => {
  await pool.end();
});

const dbTest = test.extend<{
  repository: string;
  machine: string;
  input: (overrides?: Partial<LearningInput>) => LearningInput;
}>({
  repository: async ({ task }, use) => {
    const repository = `test-${task.id}/${randomUUID()}`;
    try {
      await use(repository);
    } finally {
      await pool.query('DELETE FROM learnings WHERE repository = $1', [repository]);
    }
  },
  machine: async ({ task }, use) => {
    const machine = `test-${task.id}-${randomUUID()}`;
    try {
      await use(machine);
    } finally {
      await pool.query('DELETE FROM learning_machines WHERE name = ANY($1::text[])', [
        [machine, `${machine}-other`],
      ]);
    }
  },
  input: ({ repository }, use) =>
    use((overrides = {}) => ({
      repository,
      paths: ['/src/store.ts'],
      title: 'Store lesson',
      description: 'Keep store mutations atomic.',
      markdown: 'Keep mutations atomic.',
      source: { harness: 'codex', model: 'Sol', sessionId: 'capture' },
      branch: null,
      ...overrides,
    })),
});

const archiveSource: Source = {
  harness: 'codex',
  model: 'Sol',
  sessionId: 'archive',
  pr: 42,
  commit: 'abcd123',
  evidence: 'Two copies of the same lesson',
};

dbTest(
  'migrates repeatedly, provisions hashed tokens, and rotates a machine token',
  async ({ machine }) => {
    const token = randomUUID();
    const replacement = randomUUID();
    await expect(store.authenticate(token)).resolves.toBeNull();
    await expect(store.provision(machine, '')).rejects.toBeInstanceOf(TypeError);
    await expect(store.authenticate('')).resolves.toBeNull();

    await store.provision(machine, token);
    await store.migrate();
    await expect(store.authenticate(token)).resolves.toBe(machine);
    const { rows } = await pool.query(
      `
    SELECT octet_length(token_hash) AS bytes, token_hash = convert_to($2, 'UTF8') AS raw
    FROM learning_machines WHERE name = $1
  `,
      [machine, token],
    );
    expect(rows).toEqual([{ bytes: 32, raw: false }]);
    await expect(store.provision(`${machine}-other`, token)).rejects.toMatchObject({
      code: '23505',
    });

    await store.provision(machine, replacement);
    await expect(store.authenticate(token)).resolves.toBeNull();
    await expect(store.authenticate(replacement)).resolves.toBe(machine);
  },
);

dbTest(
  'creates, reads, and revises a learning while retaining its original payload',
  async ({ input, machine }) => {
    const original = input({ paths: ['/a.ts', '/docs/'] });
    const created = await store.create(original, machine);
    expect(created).toEqual({
      ...original,
      id: expect.any(String),
      version: 1,
      archived: false,
      note: null,
      machine,
      createdAt: expect.any(String),
      updatedAt: expect.any(String),
      links: [],
      usage: { searchHits: 0, reads: 0, lastUsedAt: null },
    });
    expect(created.updatedAt).toBe(created.createdAt);
    await expect(store.get(created.id)).resolves.toEqual(created);

    const changed = input({
      paths: ['/'],
      title: 'Prefer a single write',
      markdown: 'The earlier note was incomplete.',
      source: archiveSource,
    });
    const editor = `${machine}-editor`;
    const expected = {
      ...changed,
      id: created.id,
      version: 2,
      archived: false,
      note: 'Clarify',
      machine: editor,
      createdAt: created.createdAt,
      updatedAt: expect.any(String),
      links: [],
      usage: { searchHits: 0, reads: 0, lastUsedAt: null },
    };
    await expect(store.update(created.id, 1, changed, 'Clarify', editor)).resolves.toEqual(
      expected,
    );
    await expect(store.update(created.id, 1, original, 'Stale', machine)).resolves.toBeNull();
    await expect(store.get(created.id)).resolves.toEqual(expected);
    await expect(store.history(created.id)).resolves.toEqual([created, expected]);

    const missing = randomUUID();
    await expect(store.get(missing)).resolves.toBeNull();
    await expect(store.history(missing)).resolves.toEqual([]);
    await expect(store.update(missing, 1, changed, 'Missing', machine)).resolves.toBeNull();
    await expect(store.archive(missing, 1, 'Missing', archiveSource, machine)).resolves.toBeNull();
  },
);

dbTest(
  'allows one concurrent writer per version and records only the committed revision',
  async ({ input, machine }) => {
    const created = await store.create(input(), machine);
    const outcomes = await Promise.all([
      store.update(created.id, 1, input({ title: 'One' }), 'One', machine),
      store.update(created.id, 1, input({ title: 'Two' }), 'Two', machine),
    ]);
    expect(outcomes.filter((outcome) => outcome === null)).toEqual([null]);
    const winner = outcomes.find((outcome) => outcome !== null);
    expect(winner).toMatchObject({ id: created.id, version: 2 });
    await expect(store.get(created.id)).resolves.toEqual(winner);
    await expect(store.history(created.id)).resolves.toEqual([created, winner]);
  },
);

dbTest(
  'preserves link direction, metadata, and uniqueness when either endpoint is read',
  async ({ input, machine, repository }) => {
    const [first, middle, last] = await Promise.all([
      store.create(input(), machine),
      store.create(input(), machine),
      store.create(input(), machine),
    ]);
    const reason = 'Related technique';
    expect(await store.link(first.id, middle.id, reason, archiveSource, machine)).toBe(true);
    expect(await store.link(middle.id, last.id, 'Follow-up', archiveSource, machine)).toBe(true);
    expect(await store.link(first.id, middle.id, 'Duplicate', archiveSource, machine)).toBe(false);
    expect(await store.link(middle.id, middle.id, reason, archiveSource, machine)).toBe(false);
    expect(await store.link(randomUUID(), first.id, reason, archiveSource, machine)).toBe(false);
    expect(await store.link(first.id, randomUUID(), reason, archiveSource, machine)).toBe(false);

    const incoming = {
      id: expect.any(String),
      fromId: first.id,
      toId: middle.id,
      reason,
      source: archiveSource,
      machine,
    };
    const outgoing = { ...incoming, fromId: middle.id, toId: last.id, reason: 'Follow-up' };
    const read = await store.get(middle.id);
    expect(read?.links).toEqual([incoming, outgoing]);
    await expect(store.get(first.id)).resolves.toEqual({
      ...first,
      links: read?.links.slice(0, 1),
    });
    await expect(store.get(last.id)).resolves.toEqual({ ...last, links: read?.links.slice(1) });
    await expect(store.history(middle.id)).resolves.toEqual([read]);
    // Search shows each linked learning's id, title, and the reason, never its content.
    const { results } = await store.search({ repository, exactPaths: middle.paths });
    expect(results.find(({ id }) => id === middle.id)?.links).toEqual([
      { learningId: first.id, title: first.title, reason, direction: 'incoming' },
      { learningId: last.id, title: last.title, reason: 'Follow-up', direction: 'outgoing' },
    ]);

    // Linked back, the pair is one mutual entry on each side, with each side's reason in place.
    expect(await store.link(last.id, middle.id, 'Prerequisite', archiveSource, machine)).toBe(true);
    const linksOf = async (id: string) =>
      (await store.search({ repository, exactPaths: middle.paths })).results.find(
        (result) => result.id === id,
      )?.links;
    expect(await linksOf(middle.id)).toEqual([
      { learningId: first.id, title: first.title, reason, direction: 'incoming' },
      {
        learningId: last.id,
        title: last.title,
        direction: 'mutual',
        reasons: { outgoing: 'Follow-up', incoming: 'Prerequisite' },
      },
    ]);
    expect(await linksOf(last.id)).toEqual([
      {
        learningId: middle.id,
        title: middle.title,
        direction: 'mutual',
        reasons: { outgoing: 'Prerequisite', incoming: 'Follow-up' },
      },
    ]);
    // get keeps both links as their own records.
    expect((await store.get(last.id))?.links.map(({ fromId, toId }) => [fromId, toId])).toEqual([
      [middle.id, last.id],
      [last.id, middle.id],
    ]);
  },
);

dbTest(
  'archives and links atomically, rejects invalid references and stale versions',
  async ({ input, machine, repository }) => {
    const created = await store.create(input(), machine);
    const target = await store.create(input(), machine);
    const untouched = await store.create(input(), machine);

    await expect(
      store.archive(created.id, 1, 'Missing target', archiveSource, machine, randomUUID()),
    ).resolves.toBeNull();
    await expect(
      store.archive(created.id, 1, 'Self link', archiveSource, machine, created.id),
    ).resolves.toBeNull();
    await expect(
      store.archive(created.id, 2, 'Stale', archiveSource, machine, target.id),
    ).resolves.toBeNull();
    await expect(store.history(created.id)).resolves.toEqual([created]);
    await expect(store.get(target.id)).resolves.toEqual(target);

    const archived = await store.archive(
      created.id,
      1,
      'Obsolete',
      archiveSource,
      machine,
      target.id,
    );
    const link = {
      id: expect.any(String),
      fromId: created.id,
      toId: target.id,
      reason: 'Obsolete',
      source: archiveSource,
      machine,
    };
    expect(archived).toEqual({
      ...created,
      archived: true,
      version: 2,
      source: archiveSource,
      note: 'Obsolete',
      updatedAt: expect.any(String),
      links: [link],
    });
    await expect(store.get(created.id)).resolves.toEqual(archived);
    await expect(store.get(target.id)).resolves.toEqual({ ...target, links: [link] });
    await expect(store.history(created.id)).resolves.toEqual([
      { ...created, links: [link] },
      archived,
    ]);
    await expect(store.update(created.id, 2, input(), 'Archived', machine)).resolves.toBeNull();
    await expect(
      store.archive(created.id, 2, 'Already archived', archiveSource, machine, untouched.id),
    ).resolves.toBeNull();
    await expect(store.get(untouched.id)).resolves.toEqual(untouched);

    expect(
      await store.archive(untouched.id, 1, 'No related learning', archiveSource, machine),
    ).toMatchObject({ archived: true, links: [] });
    const remaining = await store.search({ repository, exactPaths: created.paths });
    expect(remaining.results.map(({ id }) => id)).toEqual([target.id]);
  },
);

dbTest.for([false, true])(
  'rolls back a failed archive link (rollback transport failure = %s)',
  async (failRollback, { input, machine }) => {
    const original = await store.create(input(), machine);
    const target = await store.create(input(), machine);
    const dedicated = new Pool({ connectionString, max: 1, connectionTimeoutMillis: 2000 });
    const client = await dedicated.connect();
    const writeFailure = new Error('Link write failed');
    const rollbackFailure = new Error('Rollback transport failed');
    const runQuery = client.query.bind(client);
    const query = vi.spyOn(client, 'query').mockImplementation(
      new Proxy(runQuery, {
        apply(run, thisArg, args) {
          const sql: unknown = args[0];
          if (typeof sql === 'string' && sql.includes('INSERT INTO learning_links'))
            return Promise.reject(writeFailure);
          if (failRollback && sql === 'ROLLBACK') return Promise.reject(rollbackFailure);
          return Reflect.apply(run, thisArg, args) as unknown;
        },
      }),
    );
    client.release();

    try {
      const archive = new Store(dedicated).archive(
        original.id,
        1,
        'Must roll back',
        archiveSource,
        machine,
        target.id,
      );
      if (failRollback) {
        await expect(archive).rejects.toMatchObject({
          errors: [writeFailure, rollbackFailure],
          cause: rollbackFailure,
        });
        expect(dedicated.totalCount).toBe(0);
      } else {
        await expect(archive).rejects.toBe(writeFailure);
      }
    } finally {
      query.mockRestore();
      await dedicated.end();
    }

    await expect(store.get(original.id)).resolves.toEqual(original);
    await expect(store.history(original.id)).resolves.toEqual([original]);
    await expect(store.get(target.id)).resolves.toEqual(target);
  },
);

dbTest(
  'stores the branch, promotes it in place, and records it in every revision',
  async ({ input, machine, repository }) => {
    const created = await store.create(input({ branch: 'feat/x' }), machine);
    expect(created.branch).toBe('feat/x');
    await expect(store.get(created.id)).resolves.toMatchObject({ branch: 'feat/x' });
    const source = { ...archiveSource, commit: 'abcdef1234567' };
    const promoted = await store.update(
      created.id,
      1,
      input({ branch: null, source }),
      'Promoted after #42 merged as abcdef1',
      machine,
    );
    expect(promoted).toMatchObject({ id: created.id, version: 2, branch: null, source });
    const history = await store.history(created.id);
    expect(history.map(({ branch }) => branch)).toEqual(['feat/x', null]);
    const main = await store.search({ repository });
    expect(main.results.map(({ id }) => id)).toEqual([created.id]);
    const archived = await store.archive(created.id, 2, 'Obsolete', archiveSource, machine);
    expect(archived).toMatchObject({ branch: null, archived: true });
  },
);

dbTest('rejects an empty branch name', async ({ input, machine }) => {
  await expect(store.create(input({ branch: '' }), machine)).rejects.toThrow(
    /learnings_branch_check/,
  );
});
