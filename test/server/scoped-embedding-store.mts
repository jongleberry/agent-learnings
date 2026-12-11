import type { Pool } from 'pg';
import { EmbeddingStore } from '../../server/embedding-store.mjs';
import type { ProviderName, SweptLearning } from '../../server/embedding-store.mjs';

/**
 * The sweep reads the whole shared test database, so concurrent test files would queue each other's
 * fixtures. This store sweeps only the learnings of one repository.
 */
export class ScopedEmbeddingStore extends EmbeddingStore {
  private readonly scope: { pool: Pool; repository: string };

  constructor(pool: Pool, repository: string, provider: ProviderName = 'openai') {
    super(pool, provider);
    this.scope = { pool, repository };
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
}
