import type { Pool } from 'pg';
import { EmbeddingStore } from '../../server/embedding-store.mjs';
import type { DueBatch, SweptLearning } from '../../server/embedding-store.mjs';

/**
 * The sweep and batch maintenance read the whole shared test database, so concurrent test files
 * would sweep, submit, collect and prune each other's fixtures. This store sees only the learnings
 * of one repository and, when `model` is given, only the batches reserved under that model.
 */
export class ScopedEmbeddingStore extends EmbeddingStore {
  private readonly scope: { pool: Pool; repository: string; model: string | undefined };

  constructor(pool: Pool, repository: string, model?: string) {
    super(pool);
    this.scope = { pool, repository, model };
  }

  /** The first `size` of this repository's learnings after `after`, flagged like the real sweep. */
  override async sweepPage(after: string, size: number, model: string): Promise<SweptLearning[]> {
    const { rows } = await this.scope.pool.query<{ id: string }>(
      'SELECT id FROM learnings WHERE repository = $1',
      [this.scope.repository],
    );
    const own = new Set(rows.map(({ id }) => id));
    const found: SweptLearning[] = [];
    let cursor = after;
    while (found.length < size) {
      // oxlint-disable-next-line no-await-in-loop -- pages are read in id order
      const page = await super.sweepPage(cursor, size, model);
      found.push(...page.filter(({ id }) => own.has(id)));
      if (page.length < size) break;
      cursor = page.at(-1)!.id;
    }
    return found.slice(0, size);
  }

  override async dueBatches(limit: number): Promise<DueBatch[]> {
    const due = await super.dueBatches(1000);
    return this.scope.model === undefined
      ? due.slice(0, limit)
      : due.filter(({ model }) => model === this.scope.model).slice(0, limit);
  }

  override async unsubmittedBatches(limit: number, olderThanSeconds: number): Promise<string[]> {
    const ids = await super.unsubmittedBatches(1000, olderThanSeconds);
    if (this.scope.model === undefined) return ids.slice(0, limit);
    const { rows } = await this.scope.pool.query<{ id: string }>(
      'SELECT id FROM embedding_batches WHERE id = ANY($1::uuid[]) AND model = $2',
      [ids, this.scope.model],
    );
    return rows.slice(0, limit).map(({ id }) => id);
  }

  override async pruneBatches(limit: number): Promise<number> {
    // Only the suite that owns the pruning assertion runs the real, unscoped statement.
    return this.scope.model === undefined ? super.pruneBatches(limit) : 0;
  }
}
