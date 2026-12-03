import type { Pool } from 'pg';
import { embeddingSql } from './store-queries.mjs';

export interface LearningVersion {
  id: string;
  version: number;
}

export interface EmbeddingInput extends LearningVersion {
  title: string;
  markdown: string;
}

export interface SweptLearning extends LearningVersion {
  stale: boolean;
}

export interface StoredEmbedding extends LearningVersion {
  embedding: number[];
}

export type BatchStatus = 'pending' | 'submitted' | 'completed' | 'partial' | 'failed';

export interface DueBatch {
  id: string;
  providerBatchId: string;
  model: string;
  /** Submitted more than 25 hours ago, past the provider's 24 hour window. */
  overdue: boolean;
}

/** The first id the sweep walks past: the smallest UUID. */
export const sweepStart = '00000000-0000-0000-0000-000000000000';

/** Reads and writes for the embedding worker: current content, results, the sweep, and batches. */
export class EmbeddingStore {
  private readonly pool: Pool;

  constructor(pool: Pool) {
    this.pool = pool;
  }

  async inputs(ids: string[]): Promise<EmbeddingInput[]> {
    const { rows } = await this.pool.query<EmbeddingInput>(embeddingSql.inputs, [ids]);
    return rows;
  }

  /** Writes each embedding only if the learning is still at the version that was embedded. */
  async putEmbeddings(model: string, embeddings: StoredEmbedding[]): Promise<number> {
    const { rowCount } = await this.pool.query(embeddingSql.putEmbeddings, [
      embeddings.map(({ id }) => id),
      embeddings.map(({ version }) => version),
      embeddings.map(({ embedding }) => JSON.stringify(embedding)),
      model,
    ]);
    return rowCount!;
  }

  /** Records that the provider permanently rejected these versions, so the sweep skips them. */
  async rejectVersions(model: string, versions: LearningVersion[]): Promise<void> {
    if (versions.length === 0) return;
    await this.pool.query(embeddingSql.reject, [
      versions.map(({ id }) => id),
      versions.map(({ version }) => version),
      model,
    ]);
  }

  async sweepPage(after: string, size: number, model: string): Promise<SweptLearning[]> {
    const { rows } = await this.pool.query<SweptLearning>(embeddingSql.sweep, [after, size, model]);
    return rows;
  }

  async reserveBatch(model: string, learnings: LearningVersion[]): Promise<string> {
    const { rows } = await this.pool.query<{ id: string }>(embeddingSql.reserve, [
      model,
      learnings.map(({ id }) => id),
      learnings.map(({ version }) => version),
    ]);
    // The statement inserts exactly one batch row.
    return rows[0]!.id;
  }

  async batch(id: string): Promise<{ status: BatchStatus; model: string } | null> {
    const { rows } = await this.pool.query<{ status: BatchStatus; model: string }>(
      embeddingSql.batch,
      [id],
    );
    return rows[0] ?? null;
  }

  async batchInputs(id: string): Promise<EmbeddingInput[]> {
    const { rows } = await this.pool.query<EmbeddingInput>(embeddingSql.batchInputs, [id]);
    return rows;
  }

  /** Every version the batch still holds, including ones whose learning has since changed. */
  async batchReservations(id: string): Promise<LearningVersion[]> {
    const { rows } = await this.pool.query<LearningVersion>(embeddingSql.reservations, [id]);
    return rows;
  }

  async markSubmitted(id: string, providerBatchId: string): Promise<boolean> {
    const { rowCount } = await this.pool.query(embeddingSql.submit, [id, providerBatchId]);
    return rowCount === 1;
  }

  /** Ends a batch and releases its reservations; returns the learnings it had reserved. */
  async resolveBatch(
    id: string,
    status: 'completed' | 'partial' | 'failed',
  ): Promise<LearningVersion[]> {
    const { rows } = await this.pool.query<LearningVersion>(embeddingSql.resolve, [id, status]);
    return rows;
  }

  async dueBatches(limit: number): Promise<DueBatch[]> {
    const { rows } = await this.pool.query<DueBatch>(embeddingSql.due, [limit]);
    return rows;
  }

  async touchBatch(id: string): Promise<void> {
    await this.pool.query(embeddingSql.touch, [id]);
  }

  async unsubmittedBatches(limit: number, olderThanSeconds: number): Promise<string[]> {
    const { rows } = await this.pool.query<{ id: string }>(embeddingSql.unsubmitted, [
      limit,
      olderThanSeconds,
    ]);
    return rows.map(({ id }) => id);
  }

  async pruneBatches(limit: number): Promise<number> {
    const { rowCount } = await this.pool.query(embeddingSql.prune, [limit]);
    return rowCount!;
  }
}
