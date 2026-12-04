import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { afterAll, beforeAll, expect, test, vi } from 'vitest';
import type { LearningInput, Source } from '../../shared/contracts.mjs';
import { EmbeddingStore } from '../../server/embedding-store.mjs';
import { plainWords } from '../../server/search-words.mjs';
import { Store } from '../../server/store.mjs';

const connectionString = process.env.TEST_DATABASE_URL;
if (!connectionString) throw new Error('Set TEST_DATABASE_URL to a PostgreSQL 18 test database');

const pool = new Pool({ connectionString, connectionTimeoutMillis: 2000 });
const store = new Store(pool);
const embeddingStore = new EmbeddingStore(pool);

const queryEmbedding = (embedding: number[]) => ({ embedding, model: 'test-model' });

function putEmbedding(id: string, version: number, embedding: number[]) {
  return embeddingStore.putEmbeddings('test-model', [{ id, version, embedding }]);
}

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
      paths: ['src/store.ts'],
      title: 'Store lesson',
      markdown: 'Keep mutations atomic.',
      source: { harness: 'codex', model: 'Sol', sessionId: 'capture' },
      ...overrides,
    })),
});

const archiveSource: Source = {
  harness: 'codex',
  model: 'Sol',
  sessionId: 'archive',
  branch: 'cleanup',
  pr: 42,
  commit: 'abcd123',
  evidence: 'Two copies of the same lesson',
};

function vector(first: number, second = 0): number[] {
  const embedding = Array<number>(1536).fill(0);
  embedding[0] = first;
  embedding[1] = second;
  return embedding;
}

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
    const original = input({ paths: ['a.ts', 'docs/'] });
    const created = await store.create(original, machine);
    expect(created).toEqual({
      ...original,
      id: expect.any(String),
      version: 1,
      archived: false,
      note: null,
      machine,
      links: [],
      usage: { searchHits: 0, reads: 0, lastUsedAt: null },
    });
    await expect(store.get(created.id)).resolves.toEqual(created);

    const changed = input({
      paths: [],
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
    const results = await store.search({
      repository,
      paths: middle.paths,
      mode: 'path',
      limit: 10,
    });
    expect(results.find(({ id }) => id === middle.id)?.links).toEqual(read?.links);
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
    const remaining = await store.search({
      repository,
      paths: created.paths,
      mode: 'path',
      limit: 10,
    });
    expect(remaining.map(({ id }) => id)).toEqual([target.id]);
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
  'matches exact files and explicit directory scopes without matching sibling prefixes',
  async ({ input, machine, repository }) => {
    const file = await store.create(input({ paths: ['src/store.ts'] }), machine);
    const directory = await store.create(input({ paths: ['src/', 'src/'] }), machine);
    const siblingFile = await store.create(input({ paths: ['src/store.tsx'] }), machine);
    const siblingDirectory = await store.create(input({ paths: ['src-tools/store.ts'] }), machine);
    const exactDirectoryName = await store.create(input({ paths: ['src'] }), machine);
    const repoWide = await store.create(input({ paths: [] }), machine);
    const wildcard = await store.create(input({ paths: ['sr%_/store.ts'] }), machine);

    const search = { repository, mode: 'path', limit: 10 } as const;
    const exact = await store.search({ ...search, paths: ['src/store.ts'] });
    expect(exact.map(({ id }) => id).toSorted()).toEqual(
      [file.id, directory.id, repoWide.id].toSorted(),
    );
    expect(exact.find(({ id }) => id === directory.id)?.matchedPaths).toEqual(['src/']);
    expect(exact.find(({ id }) => id === repoWide.id)?.matchedPaths).toEqual([]);

    const recursive = await store.search({ ...search, paths: ['src/'] });
    expect(recursive.map(({ id }) => id).toSorted()).toEqual(
      [file.id, directory.id, siblingFile.id, repoWide.id].toSorted(),
    );
    expect(recursive.find(({ id }) => id === file.id)?.matchedPaths).toEqual(['src/store.ts']);
    expect(recursive.map(({ id }) => id)).not.toContain(siblingDirectory.id);

    const nameOnly = await store.search({ ...search, paths: ['src'] });
    expect(nameOnly.map(({ id }) => id).toSorted()).toEqual(
      [exactDirectoryName.id, repoWide.id].toSorted(),
    );
    const literal = await store.search({ ...search, paths: ['sr%_/'] });
    expect(literal.map(({ id }) => id).toSorted()).toEqual([wildcard.id, repoWide.id].toSorted());
    await expect(store.search({ ...search, paths: ['src/'], limit: 0 })).resolves.toEqual([]);
  },
);

dbTest(
  'ranks full-text matches and combines hybrid signals within hard path eligibility',
  async ({ input, machine, repository }) => {
    const exact = await store.create(
      input({ title: 'Queue worker retries', paths: ['src/queue.ts'] }),
      machine,
    );
    const repoWide = await store.create(
      input({ paths: [], markdown: 'A queue worker retries.' }),
      machine,
    );
    const pathOnly = await store.create(input({ paths: ['src/queue.ts'] }), machine);
    const wrongPath = await store.create(
      input({ title: 'Queue worker retries', paths: ['src/queue.tsx'] }),
      machine,
    );
    const vectorOnly = await store.create(input({ paths: ['src/queue.ts'] }), machine);
    await putEmbedding(wrongPath.id, 1, vector(1));
    await putEmbedding(vectorOnly.id, 1, vector(1));

    const base = { repository, query: '"queue worker"', paths: ['src/queue.ts'], limit: 10 };
    expect((await store.search({ ...base, mode: 'text' })).map(({ id }) => id)).toEqual([
      exact.id,
      repoWide.id,
    ]);
    expect((await store.search({ ...base, mode: 'text', limit: 1 })).map(({ id }) => id)).toEqual([
      exact.id,
    ]);
    expect(
      (await store.search({ ...base, mode: 'semantic' }, queryEmbedding(vector(1)))).map(
        ({ id }) => id,
      ),
    ).toEqual([vectorOnly.id]);
    const hybrid = await store.search({ ...base, mode: 'hybrid' }, queryEmbedding(vector(1)));
    expect(hybrid.map(({ id }) => id).toSorted()).toEqual(
      [exact.id, repoWide.id, pathOnly.id, vectorOnly.id].toSorted(),
    );
    const pathFallback = await store.search({ ...base, mode: 'hybrid', query: 'unmatched' });
    expect(pathFallback.map(({ id }) => id).toSorted()).toEqual(
      [exact.id, repoWide.id, pathOnly.id, vectorOnly.id].toSorted(),
    );
    const lexicalFallback = await store.search({
      repository,
      mode: 'hybrid',
      query: 'retries',
      limit: 10,
      excludeId: wrongPath.id,
    });
    expect(lexicalFallback.map(({ id }) => id)).toEqual([exact.id, repoWide.id]);
    await expect(
      store.search({ repository, mode: 'hybrid', query: '"worker queue"', limit: 10 }),
    ).resolves.toEqual([]);
    await expect(
      new Store(pool).search(
        { ...base, repository: `test/${randomUUID()}`, mode: 'hybrid' },
        queryEmbedding(vector(1)),
      ),
    ).resolves.toEqual([]);
  },
);

dbTest(
  'ranks current vectors by cosine distance and exposes active missing embeddings for catch-up',
  async ({ input, machine, repository }) => {
    const near = await store.create(input(), machine);
    const far = await store.create(input(), machine);
    const pending = await store.create(input(), machine);
    const archived = await store.create(input(), machine);
    await putEmbedding(near.id, 1, vector(1));
    await putEmbedding(far.id, 1, vector(0, 1));
    await putEmbedding(archived.id, 1, vector(1));
    await store.archive(archived.id, 1, 'Archived first', archiveSource, machine);
    await putEmbedding(archived.id, 2, vector(1));
    await putEmbedding(randomUUID(), 1, vector(1));

    const semantic = { repository, mode: 'semantic', limit: 10 } as const;
    expect((await store.search(semantic, queryEmbedding(vector(1)))).map(({ id }) => id)).toEqual([
      near.id,
      far.id,
    ]);
    expect(
      (await store.search({ ...semantic, excludeId: near.id }, queryEmbedding(vector(1)))).map(
        ({ id }) => id,
      ),
    ).toEqual([far.id]);
    await expect(store.search(semantic, queryEmbedding(vector(0)))).resolves.toEqual([]);
    await expect(store.search(semantic)).resolves.toEqual([]);
    await expect(putEmbedding(pending.id, 1, [1, 2])).rejects.toMatchObject({
      code: '22000',
    });
    await expect(putEmbedding(pending.id, 1, vector(0))).rejects.toMatchObject({
      code: '23514',
    });

    await store.update(near.id, 1, input({ title: 'Updated' }), 'Changed', machine);
    await expect(putEmbedding(near.id, 1, vector(1))).resolves.toBe(0);
    expect((await store.search(semantic, queryEmbedding(vector(1)))).map(({ id }) => id)).toEqual([
      far.id,
    ]);

    await expect(putEmbedding(near.id, 2, vector(1))).resolves.toBe(1);
    await expect(putEmbedding(near.id, 1, vector(-1))).resolves.toBe(0);
    expect((await store.search(semantic, queryEmbedding(vector(1)))).map(({ id }) => id)).toEqual([
      near.id,
      far.id,
    ]);
  },
);

dbTest(
  'matches a saved title with search operators when its words are quoted',
  async ({ input, machine, repository }) => {
    const title = 'Avoid -force pushes';
    const saved = await store.create(input({ title }), machine);
    const search = { repository, mode: 'text' as const, limit: 10 };
    // Parsed as web search, `-force` excludes the learning that contains it.
    await expect(store.search({ ...search, query: title })).resolves.toEqual([]);
    const plain = await store.search({ ...search, query: plainWords(title) });
    expect(plain.map(({ id }) => id)).toEqual([saved.id]);
  },
);
