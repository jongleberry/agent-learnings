import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { afterAll, beforeAll, expect, test } from 'vitest';
import type { LearningInput } from '../../shared/contracts.mjs';
import { EmbeddingStore } from '../../server/embedding-store.mjs';
import { plainWords } from '../../server/search-words.mjs';
import { Store } from '../../server/store.mjs';
import type { SearchFilters } from '../../server/store.mjs';

const connectionString = process.env.TEST_DATABASE_URL;
if (!connectionString) throw new Error('Set TEST_DATABASE_URL to a PostgreSQL 18 test database');

const pool = new Pool({ connectionString, connectionTimeoutMillis: 2000 });
const store = new Store(pool);
const embeddingStore = new EmbeddingStore(pool, 'openai');
const geminiStore = new EmbeddingStore(pool, 'gemini');
const machine = `test-search-${randomUUID()}`;
const source = { harness: 'codex', model: 'Sol', sessionId: 'search' } as const;

beforeAll(async () => {
  await store.migrate();
});

afterAll(async () => {
  await pool.end();
});

function vector(first: number, second = 0): number[] {
  const embedding = Array<number>(1536).fill(0);
  embedding[0] = first;
  embedding[1] = second;
  return embedding;
}

const queryEmbedding = (embedding: number[]) => ({ embedding, model: 'test-model' });

interface Context {
  repository: string;
  add: (title: string, overrides?: Partial<LearningInput>) => ReturnType<Store['create']>;
  /** Titles of the first page, in order. */
  titles: (filters?: Partial<SearchFilters>) => Promise<string[]>;
  embed: (id: string, embedding: number[]) => Promise<number>;
}

/** Each test gets its own repository, removed afterwards. */
const searchTest = test.extend<Context>({
  // oxlint-disable-next-line no-empty-pattern -- Vitest fixtures take their dependencies first.
  repository: async ({}, use) => {
    const repository = `test-search/${randomUUID()}`;
    try {
      await use(repository);
    } finally {
      await pool.query('DELETE FROM learnings WHERE repository = $1', [repository]);
    }
  },
  add: ({ repository }, use) =>
    use((title, overrides = {}) =>
      store.create(
        {
          repository,
          paths: ['/'],
          title,
          description: `${title} summary`,
          markdown: 'Body.',
          source,
          branch: null,
          ...overrides,
        },
        machine,
      ),
    ),
  titles: ({ repository }, use) =>
    use(async (filters = {}) =>
      (await store.search({ repository, ...filters })).results.map(({ title }) => title),
    ),
  // oxlint-disable-next-line no-empty-pattern -- Vitest fixtures take their dependencies first.
  embed: async ({}, use) =>
    use((id, embedding) =>
      embeddingStore.putEmbeddings('test-model', [{ id, version: 1, embedding }]),
    ),
});

searchTest(
  'matches paths hierarchically and ranks the most specific scope first',
  async ({ add, titles }) => {
    await add('Root');
    await add('Folder', { paths: ['/src/'] });
    await add('File', { paths: ['/src/store.ts'] });
    await add('Glob', { paths: ['/src/sql/*.sql'] });
    await add('Sibling file', { paths: ['/src/store.tsx'] });
    await add('Sibling folder', { paths: ['/src-tools/store.ts'] });
    await add('Deeper', { paths: ['/src/sql/migrations/'] });
    await add('Literal wildcards', { paths: ['/sr%_/store.ts'] });
    await add('Bracket route', { paths: ['/app/[id]/page.tsx'] });

    expect(await titles({ paths: ['/src/store.ts'] })).toEqual(['File', 'Folder', 'Root']);
    expect(await titles({ paths: ['/src/sql/a.sql'] })).toEqual(['Glob', 'Folder', 'Root']);
    expect(await titles({ paths: ['/src/sql/migrations/0001.sql'] })).toEqual([
      'Deeper',
      'Folder',
      'Root',
    ]);
    // A folder takes in every scope under it, and the folders and root above it.
    expect((await titles({ paths: ['/src/'] })).toSorted()).toEqual(
      ['Deeper', 'File', 'Folder', 'Glob', 'Root', 'Sibling file'].toSorted(),
    );
    expect(await titles({ paths: ['/sr%_/'] })).toEqual(['Literal wildcards', 'Root']);
    expect(await titles({ paths: ['/app/[id]/page.tsx'] })).toEqual(['Bracket route', 'Root']);
    expect(await titles({ paths: ['/app/i/page.tsx'] })).toEqual(['Root']);
    // Paths in a list match independently; a learning appears once.
    expect(await titles({ paths: ['/src/store.ts', '/src/store.tsx'] })).toEqual([
      'Sibling file',
      'File',
      'Folder',
      'Root',
    ]);
  },
);

searchTest('reports the saved scopes that matched', async ({ repository, add }) => {
  const saved = await add('Two scopes', { paths: ['/docs/', '/src/store.ts', '/test/'] });
  const { results } = await store.search({ repository, paths: ['/src/', '/docs/a.md'] });
  expect(results).toEqual([
    {
      id: saved.id,
      repository,
      paths: ['/docs/', '/src/store.ts', '/test/'],
      title: 'Two scopes',
      description: 'Two scopes summary',
      branch: null,
      version: 1,
      archived: false,
      createdAt: saved.createdAt,
      updatedAt: saved.updatedAt,
      matchedPaths: ['/docs/', '/src/store.ts'],
      links: [],
      usage: { searchHits: 0, reads: 0, lastUsedAt: null },
    },
  ]);
  const unfiltered = await store.search({ repository });
  expect(unfiltered.results[0]?.matchedPaths).toEqual([]);
});

searchTest('matches exact scopes only with exactPaths', async ({ add, titles }) => {
  await add('Root');
  await add('Folder', { paths: ['/src/'] });
  await add('Glob', { paths: ['/src/*.ts'] });
  expect(await titles({ exactPaths: ['/'] })).toEqual(['Root']);
  expect(await titles({ exactPaths: ['/src/*.ts', '/src/'] })).toEqual(['Glob', 'Folder']);
  expect(await titles({ exactPaths: ['/src/a.ts'] })).toEqual([]);
});

searchTest(
  'requires every contains value as a literal, case-insensitive substring',
  async ({ add, titles }) => {
    await add('Retry guard', { markdown: 'Fails with idempotency_key_mismatch on replay.' });
    await add('Sharding', { description: 'Run vitest with --shard 1/3 in CI.' });
    await add('Percent', { markdown: 'Use 100% of the 50_50 split.' });
    expect(await titles({ contains: ['IDEMPOTENCY_KEY'] })).toEqual(['Retry guard']);
    expect(await titles({ contains: ['--shard'] })).toEqual(['Sharding']);
    expect(await titles({ contains: ['retry', 'replay'] })).toEqual(['Retry guard']);
    expect(await titles({ contains: ['retry', 'shard'] })).toEqual([]);
    // `%` and `_` are literal, not wildcards.
    expect(await titles({ contains: ['0% of'] })).toEqual(['Percent']);
    expect(await titles({ contains: ['50_50'] })).toEqual(['Percent']);
    expect(await titles({ contains: ['5__5'] })).toEqual([]);
  },
);

searchTest('filters and ranks by full-text words', async ({ add, titles }) => {
  await add('Queue worker retries', { markdown: 'Queue workers retry.' });
  await add('Mentions queue', { markdown: 'A queue worker retries.' });
  await add('Unrelated');
  expect(await titles({ textSearch: '"queue worker"' })).toEqual([
    'Queue worker retries',
    'Mentions queue',
  ]);
  expect(await titles({ textSearch: 'retrying' })).toEqual([
    'Queue worker retries',
    'Mentions queue',
  ]);
  expect(await titles({ textSearch: '"worker queue"' })).toEqual([]);
});

searchTest(
  'matches a saved title with search operators when its words are quoted',
  async ({ add, titles }) => {
    const title = 'Avoid -force pushes';
    await add(title);
    // Parsed as web search, `-force` excludes the learning that contains it.
    expect(await titles({ textSearch: title })).toEqual([]);
    expect(await titles({ textSearch: plainWords(title) })).toEqual([title]);
  },
);

searchTest(
  'ranks by meaning without removing results, using only vectors of the query model',
  async ({ repository, add, embed }) => {
    const near = await add('Near');
    const far = await add('Far');
    const otherModel = await add('Other model');
    const zero = await add('Unembedded');
    await embed(near.id, vector(1));
    await embed(far.id, vector(0, 1));
    await embeddingStore.putEmbeddings('another-model', [
      { id: otherModel.id, version: 1, embedding: vector(1) },
    ]);
    const search = (embedding: number[]) =>
      store.search({ repository, semanticSearch: 'meaning' }, queryEmbedding(embedding));
    const ranked = await search(vector(1));
    expect(ranked.results.map(({ title }) => title).slice(0, 2)).toEqual(['Near', 'Far']);
    expect(ranked.results.map(({ id }) => id).toSorted()).toEqual(
      [near.id, far.id, otherModel.id, zero.id].toSorted(),
    );
    // A zero query vector has no direction: nothing gets a semantic rank, nothing is removed.
    const flat = await search(vector(0));
    expect(flat.results).toHaveLength(4);
  },
);

searchTest(
  "ranks by the query model's provider set while the other provider's set is also filled",
  async ({ repository, add, embed }) => {
    const first = await add('First');
    const second = await add('Second');
    // OpenAI ranks First nearer; Gemini ranks Second nearer.
    await embed(first.id, vector(1));
    await embed(second.id, vector(0, 1));
    await geminiStore.putEmbeddings('gemini-test-model', [
      { id: first.id, version: 1, embedding: vector(0, 1) },
      { id: second.id, version: 1, embedding: vector(1) },
    ]);
    const ranked = async (model: string) =>
      (
        await store.search(
          { repository, semanticSearch: 'meaning' },
          { embedding: vector(1), model },
        )
      ).results.map(({ title }) => title);
    expect(await ranked('test-model')).toEqual(['First', 'Second']);
    expect(await ranked('gemini-test-model')).toEqual(['Second', 'First']);
  },
);

searchTest(
  'fuses text and semantic ranks, and breaks ties by specificity then recency',
  async ({ repository, add, embed }) => {
    // Text ranks: Both first, Text only second. Semantic ranks: Both first, Meaning only second.
    const both = await add('Queue retries', { markdown: 'queue queue retries' });
    const textOnly = await add('Queue mention', { markdown: 'A queue.' });
    const meaningOnly = await add('Backoff', { markdown: 'Wait between attempts.' });
    await embed(both.id, vector(1));
    await embed(meaningOnly.id, vector(1, 0.5));
    await embed(textOnly.id, vector(0, 1));
    const { results } = await store.search(
      { repository, textSearch: 'queue', semanticSearch: 'retry' },
      queryEmbedding(vector(1)),
    );
    // textSearch filters, so Backoff (no "queue") is gone even though its meaning is close.
    expect(results.map(({ title }) => title)).toEqual(['Queue retries', 'Queue mention']);

    const older = await add('Older', { paths: ['/src/'] });
    const newer = await add('Newer', { paths: ['/src/'] });
    const specific = await add('Specific', { paths: ['/src/a.ts'] });
    const unranked = await store.search({ repository, paths: ['/src/a.ts'] });
    expect(unranked.results.map(({ id }) => id)).toEqual([
      specific.id,
      newer.id,
      older.id,
      meaningOnly.id,
      textOnly.id,
      both.id,
    ]);
  },
);

searchTest(
  'breaks a tie in text or semantic rank by specificity, not by id',
  async ({ repository, add, embed }) => {
    // Same text and same vector, so both signals tie. The whole-repository learning is newer.
    const specific = await add('Queue retries', { paths: ['/src/a.ts'] });
    const general = await add('Queue retries');
    const paths = ['/src/a.ts'];
    const byText = await store.search({ repository, paths, textSearch: 'queue' });
    expect(byText.results.map(({ id }) => id)).toEqual([specific.id, general.id]);
    await embed(specific.id, vector(1));
    await embed(general.id, vector(1));
    const byMeaning = await store.search(
      { repository, paths, semanticSearch: 'retry' },
      queryEmbedding(vector(1)),
    );
    expect(byMeaning.results.map(({ id }) => id)).toEqual([specific.id, general.id]);
  },
);

searchTest(
  'searches active or archived learnings and skips excluded ids',
  async ({ repository, add, titles }) => {
    const kept = await add('Kept');
    const gone = await add('Gone');
    await store.archive(gone.id, 1, 'Obsolete', source, machine);
    expect(await titles()).toEqual(['Kept']);
    expect(await titles({ archived: true })).toEqual(['Gone']);
    expect(await titles({ excludeIds: [kept.id] })).toEqual([]);
    // Archiving drops the vector, so an archived learning is never ranked by meaning.
    const archived = await store.search(
      { repository, archived: true, semanticSearch: 'gone' },
      queryEmbedding(vector(1)),
    );
    expect(archived.results.map(({ id }) => id)).toEqual([gone.id]);
  },
);

searchTest(
  'pages through every result once with cursors, in ranked or time order',
  async ({ repository, add }) => {
    const created = [];
    for (const title of ['A', 'B', 'C', 'D', 'E']) {
      // oxlint-disable-next-line no-await-in-loop -- each learning gets a later save time
      created.push(await add(title));
    }
    const collect = async (filters: SearchFilters) => {
      const seen: string[] = [];
      let page = await store.search(filters);
      seen.push(...page.results.map(({ title }) => title));
      while (page.next) {
        // oxlint-disable-next-line no-await-in-loop -- each page starts after the previous one
        page = await store.search(filters, undefined, page.next);
        seen.push(...page.results.map(({ title }) => title));
      }
      return seen;
    };
    expect(await collect({ repository, limit: 2 })).toEqual(['E', 'D', 'C', 'B', 'A']);
    expect(await collect({ repository, limit: 5 })).toEqual(['E', 'D', 'C', 'B', 'A']);
    const since = created[1]!.updatedAt;
    expect(await collect({ repository, since, limit: 2 })).toEqual(['B', 'C', 'D', 'E']);
    // An edit moves a learning to the end of the time order.
    await store.update(
      created[1]!.id,
      1,
      {
        repository,
        paths: ['/'],
        title: 'B',
        description: 'B summary',
        markdown: 'Edited.',
        source,
        branch: null,
      },
      'Edit',
      machine,
    );
    expect(await collect({ repository, since, limit: 3 })).toEqual(['C', 'D', 'E', 'B']);
    // The limit is clamped to at least one row.
    expect((await store.search({ repository, limit: 0 })).results).toHaveLength(1);
  },
);

searchTest('shows links to learnings in other repositories', async ({ add }) => {
  const here = await add('Here');
  const elsewhere = await store.create(
    {
      repository: `test-search/${randomUUID()}`,
      paths: ['/'],
      title: 'Elsewhere',
      description: 'In another repository',
      markdown: 'Body.',
      source,
      branch: null,
    },
    machine,
  );
  try {
    expect(await store.link(here.id, elsewhere.id, 'Same fix', source, machine)).toBe(true);
    const { results } = await store.search({ repository: elsewhere.repository });
    expect(results[0]?.links).toEqual([
      { learningId: here.id, title: 'Here', reason: 'Same fix', direction: 'incoming' },
    ]);
  } finally {
    await pool.query('DELETE FROM learnings WHERE id = $1', [elsewhere.id]);
  }
});

searchTest('searches the default branch unless told otherwise', async ({ add, titles }) => {
  await add('Main');
  await add('Feature', { branch: 'feat/x' });
  await add('Other', { branch: 'feat/y' });
  await add('Cased', { branch: 'Feat/X' });
  const sorted = async (filters: Partial<SearchFilters>) => (await titles(filters)).toSorted();
  expect(await titles()).toEqual(['Main']);
  expect(await titles({ branches: [null] })).toEqual(['Main']);
  expect(await sorted({ branches: [null, 'feat/x'] })).toEqual(['Feature', 'Main']);
  expect(await titles({ branches: ['feat/x'] })).toEqual(['Feature']);
  expect(await sorted({ branches: ['feat/x', 'feat/y'] })).toEqual(['Feature', 'Other']);
  expect(await sorted({ branches: '*' })).toEqual(['Cased', 'Feature', 'Main', 'Other']);
  expect(await titles({ branches: ['missing'] })).toEqual([]);
});

searchTest('returns the branch on each result', async ({ repository, add }) => {
  await add('Feature', { branch: 'feat/x' });
  const { results } = await store.search({ repository, branches: '*' });
  expect(results.map(({ branch }) => branch)).toEqual(['feat/x']);
});
