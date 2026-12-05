import { createHash } from 'node:crypto';
import type { Pool } from 'pg';
import type { LearningInput, Source } from '../shared/contracts.mjs';
import type { OverviewInput, StalePathsInput } from '../shared/maintenance-contracts.mjs';
import type { SearchInput } from '../shared/search-contract.mjs';
import type { Learning, LearningSummary, Overview, StaleLearning } from '../shared/responses.mjs';
import type { QueryEmbedding } from './embeddings.mjs';
import type { CursorPosition } from './search-cursor.mjs';
import { branchFilter, readMigrations, sql } from './store-queries.mjs';
import { transaction } from './store-transaction.mjs';

type HistoryRow = {
  snapshots: Omit<Learning, 'links' | 'usage'>[];
  links: Learning['links'];
  usage: Learning['usage'];
};

function hashToken(token: string): Buffer {
  return createHash('sha256').update(token).digest();
}

type SearchRow = LearningSummary & CursorPosition;

/** The filters of a search, without its page position. */
export type SearchFilters = Omit<
  SearchInput,
  'cursor' | 'countUsage' | 'archived' | 'limit' | 'branches' | 'order'
> &
  Partial<Pick<SearchInput, 'archived' | 'limit' | 'branches' | 'order'>>;

/** One page of results, and where it ended when another page follows. */
export interface SearchPage {
  results: LearningSummary[];
  next: CursorPosition | null;
}

function boundedLimit(limit: number): number {
  return Math.max(1, Math.min(100, Math.trunc(limit)));
}

export class Store {
  private readonly pool: Pool;

  constructor(pool: Pool) {
    this.pool = pool;
  }

  async migrate(): Promise<void> {
    // The advisory lock serializes concurrent initializers and is released when the transaction ends.
    await transaction(this.pool, async (client) => {
      await client.query('SELECT pg_advisory_xact_lock(1634493804, 1)');
      await client.query(
        'CREATE TABLE IF NOT EXISTS schema_migrations (name text CONSTRAINT schema_migrations_pkey PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())',
      );
      const { rows } = await client.query<{ name: string }>('SELECT name FROM schema_migrations');
      const applied = new Set(rows.map((row) => row.name));
      for (const migration of readMigrations()) {
        if (applied.has(migration.name)) continue;
        // oxlint-disable-next-line no-await-in-loop -- migrations apply in file order
        await client.query(migration.sql);
        // oxlint-disable-next-line no-await-in-loop -- record each migration with its own changes
        await client.query('INSERT INTO schema_migrations (name) VALUES ($1)', [migration.name]);
      }
    });
  }

  async provision(name: string, token: string): Promise<void> {
    if (token.length === 0) throw new TypeError('A bearer token must be nonempty');

    await this.pool.query(sql.provision, [name, hashToken(token)]);
  }

  async authenticate(token: string): Promise<string | null> {
    const { rows } = await this.pool.query<{ name: string }>(sql.authenticate, [hashToken(token)]);
    return rows[0]?.name ?? null;
  }

  async create(input: LearningInput, machine: string): Promise<Learning> {
    const { rows } = await this.pool.query<Learning>(sql.create, [
      input.repository,
      input.paths,
      input.title,
      input.description,
      input.markdown,
      input.source,
      machine,
      input.branch,
    ]);
    // An unconditional INSERT of one row returns that row.
    return rows[0]!;
  }

  async get(id: string): Promise<Learning | null> {
    const { rows } = await this.pool.query<Learning>(sql.get, [id]);
    return rows[0] ?? null;
  }

  async history(id: string): Promise<Learning[]> {
    const { rows } = await this.pool.query<HistoryRow>(sql.history, [id]);
    return rows.flatMap(({ snapshots, links, usage }) =>
      snapshots.map((snapshot) => ({ ...snapshot, links, usage })),
    );
  }

  async update(
    id: string,
    version: number,
    input: LearningInput,
    note: string,
    machine: string,
  ): Promise<Learning | null> {
    const { rows } = await this.pool.query<Learning>(sql.update, [
      id,
      version,
      input.repository,
      input.paths,
      input.title,
      input.description,
      input.markdown,
      input.source,
      note,
      machine,
      input.branch,
    ]);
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
      const { rowCount } = await client.query(sql.archive, [
        id,
        version,
        note,
        source,
        machine,
        relatedId ?? null,
      ]);
      if (rowCount === 0) return null;

      if (relatedId !== undefined) {
        await client.query(sql.link, [id, relatedId, note, source, machine]);
      }

      const { rows } = await client.query<Learning>(sql.get, [id]);
      // The successful UPDATE holds the row until the transaction ends.
      return rows[0]!;
    });
  }

  /**
   * Counts one search hit or read for each given learning in today's bucket, in one statement.
   * Ids that do not exist are skipped.
   */
  async recordUsage(kind: 'search' | 'read', ids: string[]): Promise<void> {
    await this.pool.query(sql.recordUsage, [ids, kind]);
  }

  async link(
    id: string,
    targetId: string,
    reason: string,
    source: Source,
    machine: string,
  ): Promise<boolean> {
    const { rowCount } = await this.pool.query(sql.link, [id, targetId, reason, source, machine]);
    return rowCount === 1;
  }

  /**
   * One page of a search, after `after` in the search's order. A semantic query ranks only stored
   * vectors made by its model; learnings without one keep their other ranks.
   */
  async search(
    filters: SearchFilters,
    query?: QueryEmbedding,
    after?: CursorPosition,
  ): Promise<SearchPage> {
    const limit = boundedLimit(filters.limit ?? 10);
    const branches = filters.branches ?? [null];
    const { rows } = await this.pool.query<SearchRow>(sql.search, [
      filters.repository,
      filters.paths ?? null,
      filters.exactPaths ?? null,
      filters.contains ?? [],
      filters.textSearch ?? null,
      query ? JSON.stringify(query.embedding) : null,
      query?.model ?? null,
      filters.archived ?? false,
      filters.excludeIds ?? [],
      filters.since ?? null,
      after?.score ?? null,
      after?.specificity ?? null,
      after?.timeKey ?? null,
      after?.id ?? null,
      limit + 1,
      ...branchFilter(branches),
      filters.unusedSince ?? null,
      filters.maxSearchHits ?? null,
      filters.maxReads ?? null,
      filters.order === 'leastUsed',
    ]);
    // The extra row only shows that another page follows; the page ends at the row before it.
    const last = rows.length > limit ? rows[limit - 1]! : undefined;
    return {
      results: rows
        .slice(0, limit)
        .map(({ score: _score, specificity: _specificity, timeKey: _timeKey, ...row }) => row),
      next: last
        ? { score: last.score, specificity: last.specificity, timeKey: last.timeKey, id: last.id }
        : null,
    };
  }

  /** Active learnings with a saved scope that matches none of the listed files. */
  async stalePaths(input: StalePathsInput): Promise<StaleLearning[]> {
    const { rows } = await this.pool.query<StaleLearning>(sql.stalePaths, [
      input.repository,
      input.files,
      ...branchFilter(input.branches),
    ]);
    return rows;
  }

  /** Counts of a repository's learnings in total, per branch, and per folder. */
  async overview(input: OverviewInput): Promise<Overview> {
    const { rows } = await this.pool.query<Overview>(sql.overview, [
      input.repository,
      ...branchFilter(input.branches),
      input.depth,
    ]);
    // An aggregate query returns exactly one row.
    return rows[0]!;
  }
}
