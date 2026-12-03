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
    await pool.query(`DROP SCHEMA ${schema} CASCADE`);
  }
});

it('leaves the save times of records that predate the columns unknown', async () => {
  const schema = `voucha_tmp_migrate_${randomUUID().replaceAll('-', '')}`;
  await pool.query(`CREATE SCHEMA ${schema}`);
  const scratch = new Pool({ connectionString, options: `-c search_path=${schema},public` });
  try {
    const [initial, ...later] = readMigrations();
    await scratch.query(initial!.sql);
    const { rows } = await scratch.query<{ id: string }>(
      `INSERT INTO learnings (repository, paths, title, markdown, source, machine)
       VALUES ('r', '{}', 't', 'm', '{}', 'machine') RETURNING id`,
    );
    const id = rows[0]!.id;
    await scratch.query(
      "INSERT INTO learning_revisions (id, version, snapshot) VALUES ($1, 1, '{}')",
      [id],
    );
    for (const migration of later) {
      // oxlint-disable-next-line no-await-in-loop -- migrations apply in order
      await scratch.query(migration.sql);
    }
    await scratch.query(
      `INSERT INTO learnings (repository, paths, title, markdown, source, machine)
       VALUES ('r', '{}', 'new', 'm', '{}', 'machine')`,
    );
    const old = await scratch.query(
      `SELECT created_at, updated_at,
        (SELECT created_at FROM learning_revisions WHERE id = $1) AS revision_created_at
       FROM learnings WHERE id = $1`,
      [id],
    );
    expect(old.rows).toEqual([{ created_at: null, updated_at: null, revision_created_at: null }]);
    const added = await scratch.query(
      'SELECT created_at IS NOT NULL AND updated_at IS NOT NULL AS stamped FROM learnings WHERE title = $1',
      ['new'],
    );
    expect(added.rows).toEqual([{ stamped: true }]);
  } finally {
    await scratch.end();
    await pool.query(`DROP SCHEMA ${schema} CASCADE`);
  }
});

it('stamps creation and update times and clears embedding provenance on a new version', async () => {
  const repository = `test-migrations/${randomUUID()}`;
  const machine = `test-migrations-${randomUUID()}`;
  const input = {
    repository,
    paths: [],
    title: 'Stamped',
    markdown: 'Body',
    source: { harness: 'codex', model: 'Sol', sessionId: 'stamps' },
  };
  try {
    const created = await store.create(input, machine);
    const vector = Array.from({ length: 1536 }, (_, index) => (index ? 0 : 1));
    await new EmbeddingStore(pool).putEmbeddings('test-model', [
      { id: created.id, version: 1, embedding: vector },
    ]);
    const embedded = await pool.query(
      `SELECT embedding_model, embedded_at IS NOT NULL AS embedded,
        embedding_input_hash = learning_content_hash(title, markdown) AS hashed,
        updated_at = created_at AS untouched FROM learnings WHERE id = $1`,
      [created.id],
    );
    expect(embedded.rows).toEqual([
      { embedding_model: 'test-model', embedded: true, hashed: true, untouched: true },
    ]);

    await store.update(created.id, 1, { ...input, title: 'Changed' }, 'Edit', machine);
    const updated = await pool.query(
      `SELECT embedding IS NULL AS cleared, embedding_model, embedding_input_hash,
        embedded_at, updated_at > created_at AS touched,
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
