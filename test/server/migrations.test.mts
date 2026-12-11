import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { EmbeddingStore } from '../../server/embedding-store.mjs';
import { readMigrations } from '../../server/store-queries.mjs';
import { Store } from '../../server/store.mjs';

const connectionString = process.env.TEST_DATABASE_URL;
if (!connectionString) throw new Error('Set TEST_DATABASE_URL to a PostgreSQL 18 test database');

const pool = new Pool({ connectionString, connectionTimeoutMillis: 2000 });
const store = new Store(pool);

beforeAll(async () => {
  await store.migrate();
});

afterAll(async () => {
  await pool.end();
});

it('applies numbered migrations once, in order, and records them', async () => {
  const schema = `voucha_tmp_migrate_${randomUUID().replaceAll('-', '')}`;
  // no-mistakes-disable-next-line postgres-no-test-state-mutation -- the migration test applies every migration to a schema of its own, dropped below
  await pool.query(`CREATE SCHEMA ${schema}`);
  const scratch = new Pool({ connectionString, options: `-c search_path=${schema},public` });
  try {
    const scratchStore = new Store(scratch);
    await scratchStore.migrate();
    await scratchStore.migrate();
    const { rows } = await scratch.query<{ name: string }>(
      'SELECT name FROM schema_migrations ORDER BY name',
    );
    expect(rows.map(({ name }) => name)).toEqual(readMigrations().map(({ name }) => name));
    expect(rows[0]!.name).toBe('0001-initial-schema');
    await expect(scratch.query('SELECT created_at FROM learnings')).resolves.toMatchObject({
      rowCount: 0,
    });
  } finally {
    await scratch.end();
    // no-mistakes-disable-next-line postgres-no-test-state-mutation -- drops the scratch schema this test created
    await pool.query(`DROP SCHEMA ${schema} CASCADE`);
  }
});

it('stamps creation and update times and clears embedding provenance on a new version', async () => {
  const repository = `test-migrations/${randomUUID()}`;
  const machine = `test-migrations-${randomUUID()}`;
  const input = {
    repository,
    paths: ['/'],
    title: 'Stamped',
    description: 'Summary',
    markdown: 'Body',
    source: { harness: 'codex', model: 'Sol', sessionId: 'stamps' },
    branch: null,
  };
  try {
    const created = await store.create(input, machine);
    const vector = Array.from({ length: 1536 }, (_, index) => (index ? 0 : 1));
    await new EmbeddingStore(pool, 'openai').putEmbeddings('test-model', [
      { id: created.id, version: 1, embedding: vector },
    ]);
    const embedded = await pool.query(
      `SELECT openai_embedding_model AS embedding_model, openai_embedded_at IS NOT NULL AS embedded,
        openai_embedding_input_hash = learning_content_hash(title, description, markdown) AS hashed,
        updated_at = created_at AS untouched FROM learnings WHERE id = $1`,
      [created.id],
    );
    expect(embedded.rows).toEqual([
      { embedding_model: 'test-model', embedded: true, hashed: true, untouched: true },
    ]);

    await store.update(created.id, 1, { ...input, title: 'Changed' }, 'Edit', machine);
    const updated = await pool.query(
      `SELECT openai_embedding IS NULL AND gemini_embedding IS NULL AS cleared,
        openai_embedding_model AS embedding_model, openai_embedding_input_hash AS embedding_input_hash,
        openai_embedded_at AS embedded_at, updated_at > created_at AS touched,
        (SELECT count(*) FROM learning_revisions WHERE id = $1 AND created_at IS NOT NULL) AS revisions
      FROM learnings WHERE id = $1`,
      [created.id],
    );
    expect(updated.rows).toEqual([
      {
        cleared: true,
        embedding_model: null,
        embedding_input_hash: null,
        embedded_at: null,
        touched: true,
        revisions: '2',
      },
    ]);
  } finally {
    await pool.query('DELETE FROM learnings WHERE repository = $1', [repository]);
  }
});
