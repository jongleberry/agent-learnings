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

export interface EmbeddingProvider {
  readonly model: string;
  /** Embeds every input in one request; the vectors come back in input order. */
  embed(inputs: string[], timeoutMs: number): Promise<number[][]>;
}

/** A query vector and the model that made it; only stored vectors of that model are compared. */
export interface QueryEmbedding {
  embedding: number[];
  model: string;
}

/** The query embedder the API uses for semantic and hybrid search. */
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

export function queryEmbedder(provider: EmbeddingProvider): Embed {
  return async (text) => ({
    embedding: (await provider.embed([text], 5000))[0]!,
    model: provider.model,
  });
}
