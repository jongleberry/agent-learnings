import type { Pool } from 'pg';
import { embeddingSql } from './store-queries.mjs';

export interface LearningVersion {
  id: string;
  version: number;
}

export interface EmbeddingInput extends LearningVersion {
  title: string;
  description: string;
  markdown: string;
}

export interface SweptLearning extends LearningVersion {
  stale: boolean;
}

export interface StoredEmbedding extends LearningVersion {
  embedding: number[];
}

/** The first id the sweep walks past: the smallest UUID. */
export const sweepStart = '00000000-0000-0000-0000-000000000000';

/** Reads and writes for the embedding worker: current content, results, and the sweep. */
export class EmbeddingStore {
  private readonly pool: Pool;

  constructor(pool: Pool) {
    this.pool = pool;
  }

  /** Current text of the given active learnings that still need a vector from `model`. */
  async inputs(ids: string[], model: string): Promise<EmbeddingInput[]> {
    const { rows } = await this.pool.query<EmbeddingInput>(embeddingSql.inputs, [ids, model]);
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
}
