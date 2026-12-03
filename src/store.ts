import { createHash } from 'node:crypto';
import type { Pool } from 'pg';
import type { Learning, LearningInput, SearchInput, Source } from './contracts.js';
import { migration } from './store-migration.js';
import {
  getLearning,
  insertLink,
  learningColumns,
  linksColumn,
  recordRevision,
  searchLearnings,
} from './store-queries.js';
import { transaction } from './store-transaction.js';

type HistoryRow = { snapshots: Omit<Learning, 'links'>[]; links: Learning['links'] };

function hashToken(token: string): Buffer {
  return createHash('sha256').update(token).digest();
}

function boundedLimit(limit: number): number {
  return Math.max(0, Math.min(100, Math.trunc(limit)));
}

export class Store {
  private readonly pool: Pool;

  constructor(pool: Pool) {
    this.pool = pool;
  }

  async migrate(): Promise<void> {
    // One simple-query message runs the migration in a single implicit transaction.
    await this.pool.query(migration);
  }

  async provision(name: string, token: string): Promise<void> {
    if (token.length === 0) throw new TypeError('A bearer token must be nonempty');

    await this.pool.query(
      `
      INSERT INTO learning_machines (name, token_hash) VALUES ($1, $2)
      ON CONFLICT (name) DO UPDATE SET token_hash = EXCLUDED.token_hash
    `,
      [name, hashToken(token)],
    );
  }

  async authenticate(token: string): Promise<string | null> {
    const { rows } = await this.pool.query<{ name: string }>(
      'SELECT name FROM learning_machines WHERE token_hash = $1',
      [hashToken(token)],
    );
    return rows[0]?.name ?? null;
  }

  async create(input: LearningInput, machine: string): Promise<Learning> {
    const { rows } = await this.pool.query<Learning>(
      `
      WITH changed AS (
        INSERT INTO learnings (repository, paths, title, markdown, source, machine)
        VALUES ($1, $2, $3, $4, $5, $6)
        RETURNING ${learningColumns}
      ), revision AS (${recordRevision})
      SELECT ${learningColumns}, '[]'::jsonb AS links FROM changed
    `,
      [input.repository, input.paths, input.title, input.markdown, input.source, machine],
    );
    // An unconditional INSERT of one row returns that row.
    return rows[0]!;
  }

  async get(id: string): Promise<Learning | null> {
    const { rows } = await this.pool.query<Learning>(getLearning, [id]);
    return rows[0] ?? null;
  }

  async history(id: string): Promise<Learning[]> {
    const { rows } = await this.pool.query<HistoryRow>(
      `
      SELECT (
        SELECT jsonb_agg(revision.snapshot ORDER BY revision.version)
        FROM learning_revisions AS revision WHERE revision.id = learning.id
      ) AS snapshots, ${linksColumn}
      FROM learnings AS learning WHERE id = $1
    `,
      [id],
    );
    return rows.flatMap(({ snapshots, links }) =>
      snapshots.map((snapshot) => ({ ...snapshot, links })),
    );
  }

  async update(
    id: string,
    version: number,
    input: LearningInput,
    note: string,
    machine: string,
  ): Promise<Learning | null> {
    const { rows } = await this.pool.query<Learning>(
      `
      WITH changed AS (
        UPDATE learnings SET
          repository = $3, paths = $4, title = $5, markdown = $6, source = $7,
          note = $8, machine = $9, version = version + 1, embedding = NULL
        WHERE id = $1 AND version = $2 AND NOT archived
        RETURNING ${learningColumns}
      ), revision AS (${recordRevision})
      SELECT ${learningColumns}, ${linksColumn} FROM changed AS learning
    `,
      [
        id,
        version,
        input.repository,
        input.paths,
        input.title,
        input.markdown,
        input.source,
        note,
        machine,
      ],
    );
    return rows[0] ?? null;
  }

  async archive(
    id: string,
    version: number,
    note: string,
    source: Source,
    machine: string,
    relatedId?: string,
  ): Promise<Learning | null> {
    return transaction(this.pool, async (client) => {
      const { rowCount } = await client.query(
        `
        WITH changed AS (
          UPDATE learnings SET
            archived = true, note = $3, source = $4, machine = $5,
            version = version + 1, embedding = NULL
          WHERE id = $1 AND version = $2 AND NOT archived
            AND ($6::uuid IS NULL OR ($6 <> $1 AND EXISTS (SELECT 1 FROM learnings WHERE id = $6)))
          RETURNING ${learningColumns}
        )
        ${recordRevision}
      `,
        [id, version, note, source, machine, relatedId ?? null],
      );
      if (rowCount === 0) return null;

      if (relatedId !== undefined) {
        await client.query(insertLink, [id, relatedId, note, source, machine]);
      }

      const { rows } = await client.query<Learning>(getLearning, [id]);
      // The successful UPDATE holds the row until the transaction ends.
      return rows[0]!;
    });
  }

  async link(
    id: string,
    targetId: string,
    reason: string,
    source: Source,
    machine: string,
  ): Promise<boolean> {
    const { rowCount } = await this.pool.query(insertLink, [id, targetId, reason, source, machine]);
    return rowCount === 1;
  }

  async search(input: SearchInput, embedding?: number[]): Promise<Learning[]> {
    const { rows } = await this.pool.query<Learning>(searchLearnings, [
      input.repository,
      input.paths ?? [],
      input.query ?? '',
      input.mode,
      boundedLimit(input.limit),
      input.excludeId ?? null,
      JSON.stringify(embedding) ?? null,
    ]);
    return rows;
  }

  async putEmbedding(id: string, version: number, embedding: number[]): Promise<void> {
    await this.pool.query(
      `
      UPDATE learnings SET embedding = $3::vector(1536)
      WHERE id = $1 AND version = $2 AND NOT archived
    `,
      [id, version, JSON.stringify(embedding)],
    );
  }

  async pendingEmbeddings(limit: number): Promise<Learning[]> {
    const { rows } = await this.pool.query<Learning>(
      `
      WITH pending AS (
        SELECT ${learningColumns} FROM learnings
        WHERE NOT archived AND embedding IS NULL ORDER BY id LIMIT $1
      )
      SELECT ${learningColumns}, ${linksColumn} FROM pending AS learning ORDER BY id
    `,
      [boundedLimit(limit)],
    );
    return rows;
  }
}
