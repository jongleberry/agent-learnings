import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import { queryEmbedder } from '../../server/embeddings.mjs';
import type { EmbeddingProvider } from '../../server/embeddings.mjs';
import { Store } from '../../server/store.mjs';

const connectionString = process.env.TEST_DATABASE_URL;
if (!connectionString) throw new Error('Set TEST_DATABASE_URL to a PostgreSQL 18 test database');

const pool = new Pool({ connectionString, connectionTimeoutMillis: 2000 });
const run = randomUUID();
const vector = (first: number) => Array.from({ length: 1536 }, (_, index) => (index ? 0 : first));

function provider(model: string, first = 1) {
  const embed = vi.fn<EmbeddingProvider['embed']>(async () => [vector(first)]);
  return { model, embed } satisfies EmbeddingProvider;
}

beforeAll(async () => {
  await new Store(pool).migrate();
});

afterEach(() => {
  vi.restoreAllMocks();
});

afterAll(async () => {
  await pool.query('DELETE FROM query_embeddings WHERE model LIKE $1', [`test-cache-${run}%`]);
  await pool.end();
});

it('serves a repeated query from the cache without another provider call', async () => {
  const fake = provider(`test-cache-${run}-a`);
  const embed = queryEmbedder(fake, pool);
  const first = await embed('where are the tests');
  const second = await embed('where are the tests');
  expect(first).toEqual({ embedding: vector(1), model: fake.model });
  expect(second).toEqual(first);
  expect(fake.embed).toHaveBeenCalledTimes(1);
  const { rows } = await pool.query('SELECT * FROM query_embeddings WHERE model = $1', [
    fake.model,
  ]);
  expect(rows).toHaveLength(1);
  expect(JSON.stringify(rows)).not.toContain('where are the tests');
});

it('misses for different text or a different model', async () => {
  const fake = provider(`test-cache-${run}-b`);
  const other = provider(`test-cache-${run}-c`, 2);
  await queryEmbedder(fake, pool)('first text');
  await queryEmbedder(fake, pool)('second text');
  expect(fake.embed).toHaveBeenCalledTimes(2);
  await expect(queryEmbedder(other, pool)('first text')).resolves.toEqual({
    embedding: vector(2),
    model: other.model,
  });
  expect(other.embed).toHaveBeenCalledTimes(1);
});

it('keeps one row when two identical queries race', async () => {
  const fake = provider(`test-cache-${run}-d`);
  await Promise.all([queryEmbedder(fake, pool)('same'), queryEmbedder(fake, pool)('same')]);
  const { rowCount } = await pool.query('SELECT 1 FROM query_embeddings WHERE model = $1', [
    fake.model,
  ]);
  expect(rowCount).toBe(1);
});

it('still returns a vector when the cache cannot be read or written', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const broken = new Pool();
  vi.spyOn(broken, 'query').mockRejectedValue(new Error('connection lost with secret query text'));
  const fake = provider(`test-cache-${run}-e`);
  await expect(queryEmbedder(fake, broken)('query')).resolves.toEqual({
    embedding: vector(1),
    model: fake.model,
  });
  expect(log).toHaveBeenCalledWith('Agent Learnings query embedding cache read failed', {
    name: 'Error',
  });
  expect(log).toHaveBeenCalledWith('Agent Learnings query embedding cache write failed', {
    name: 'Error',
  });
});
