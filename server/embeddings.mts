import { createHash } from 'node:crypto';
import type { Pool } from 'pg';
import { z } from 'zod';
import { embeddingSql } from './store-queries.mjs';

/** A failed provider request. `status` is absent for a request that never got a response. */
export class ProviderError extends Error {
  readonly status: number | undefined;
  readonly requestId: string | undefined;

  constructor(message: string, status?: number, requestId?: string) {
    super(message);
    this.name = 'ProviderError';
    this.status = status;
    this.requestId = requestId;
  }

  /** A request the provider rejected as invalid cannot succeed on a retry. */
  get retryable(): boolean {
    const status = this.status;
    return (
      status === undefined || status >= 500 || status === 408 || status === 409 || status === 429
    );
  }

  /** The provider rejected the input itself (for example a text over the token limit). */
  get rejectedInput(): boolean {
    return this.status === 400;
  }
}

/** Every stored and query vector has this many dimensions (`vector(1536)` in the schema). */
export const embeddingDimensions = 1536;

/** What the vectors are for: stored learnings, or a search query compared against them. */
export type EmbeddingPurpose = 'document' | 'query';

export interface EmbeddingProvider {
  readonly model: string;
  /**
   * Embeds every input in one request; the vectors come back in input order. Aborting `signal`
   * cancels the request, or the wait for a rate-limit permit, and rejects. `purpose` defaults to
   * `document`; a provider without task types ignores it.
   */
  embed(
    inputs: string[],
    timeoutMs: number,
    signal?: AbortSignal,
    purpose?: EmbeddingPurpose,
  ): Promise<number[][]>;
}

/** A query vector and the model that made it; only stored vectors of that model are compared. */
export interface QueryEmbedding {
  embedding: number[];
  model: string;
}

/** The query embedder the API uses for `semanticSearch` ranking. */
export type Embed = (text: string) => Promise<QueryEmbedding>;

/** Log fields that identify a failure without carrying secrets, content, or the request body. */
export function describeError(error: unknown): Record<string, unknown> {
  if (error instanceof ProviderError) {
    return { name: error.name, status: error.status, requestId: error.requestId };
  }
  return { name: error instanceof Error ? error.name : 'UnknownError' };
}

/** Embeds one query. A failure is logged and returns nothing so keyword and path retrieval still work. */
export async function tryEmbed(
  embed: Embed | undefined,
  text: string,
): Promise<QueryEmbedding | undefined> {
  try {
    return await embed?.(text);
  } catch (error) {
    console.error('Agent Learnings query embedding failed', describeError(error));
    return undefined;
  }
}

/**
 * Embeds queries through the provider, caching each vector by model and the hash of the query text
 * so a repeated query makes no provider call. The text is never stored. A cache failure is logged
 * and the provider answers instead.
 */
export function queryEmbedder(provider: EmbeddingProvider, pool: Pool): Embed {
  const { model } = provider;
  return async (text) => {
    const hash = createHash('sha256').update(text).digest('hex');
    try {
      const { rows } = await pool.query<{ embedding: string }>(embeddingSql.getQueryEmbedding, [
        model,
        hash,
      ]);
      if (rows[0])
        return { embedding: z.array(z.number()).parse(JSON.parse(rows[0].embedding)), model };
    } catch (error) {
      console.error('Agent Learnings query embedding cache read failed', describeError(error));
    }
    const embedding = (await provider.embed([text], 5000, undefined, 'query'))[0]!;
    try {
      await pool.query(embeddingSql.putQueryEmbedding, [model, hash, JSON.stringify(embedding)]);
    } catch (error) {
      console.error('Agent Learnings query embedding cache write failed', describeError(error));
    }
    return { embedding, model };
  };
}
