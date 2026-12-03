import { z } from 'zod';

const embeddingDimensions = 1536;
const apiBase = 'https://api.openai.com';
const embeddingVector = z.array(z.number()).length(embeddingDimensions);
const embeddingsBody = z.object({
  data: z.array(z.object({ index: z.number(), embedding: embeddingVector })),
});
const batchState = z.object({
  status: z.string(),
  output_file_id: z.string().nullish(),
});
const batchOutputLine = z.object({
  custom_id: z.string(),
  response: z.object({ status_code: z.number(), body: z.unknown() }).nullish(),
});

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
}

interface BatchRequest {
  customId: string;
  text: string;
}

interface BatchResult {
  customId: string;
  embedding: number[];
}

type BatchOutcome =
  | { state: 'pending' }
  | { state: 'failed'; reason: string }
  | { state: 'completed'; results: BatchResult[]; failedLines: number };

export interface EmbeddingProvider {
  readonly model: string;
  /** Embeds every input in one request; the vectors come back in input order. */
  embed(inputs: string[], timeoutMs: number): Promise<number[][]>;
  /** Submits one Batch API job and returns the provider's batch id. */
  submitBatch(requests: BatchRequest[]): Promise<string>;
  getBatch(batchId: string): Promise<BatchOutcome>;
}

/** The query embedder the API uses for semantic and hybrid search. */
export type Embed = (text: string) => Promise<number[]>;

/** Log fields that identify a failure without carrying secrets, content, or the request body. */
export function describeError(error: unknown): Record<string, unknown> {
  if (error instanceof ProviderError) {
    return { name: error.name, status: error.status, requestId: error.requestId };
  }
  return { name: error instanceof Error ? error.name : 'UnknownError' };
}

/** One line of a Batch API output file; a line that holds an error or no vector is a failed input. */
function parseOutputLine(line: string): BatchResult | undefined {
  let value: unknown;
  try {
    value = JSON.parse(line);
  } catch {
    return undefined;
  }
  const parsed = batchOutputLine.safeParse(value);
  if (!parsed.success || parsed.data.response?.status_code !== 200) return undefined;
  const body = embeddingsBody.safeParse(parsed.data.response.body);
  const embedding = body.data?.data[0]?.embedding;
  return embedding ? { customId: parsed.data.custom_id, embedding } : undefined;
}

function parseVectors(body: unknown, count: number): number[][] {
  const { data } = embeddingsBody.parse(body);
  if (data.length !== count) throw new ProviderError('OpenAI returned a wrong number of vectors');
  return data.toSorted((a, b) => a.index - b.index).map(({ embedding }) => embedding);
}

export function openAIEmbeddings(apiKey: string, model: string): EmbeddingProvider {
  async function request(path: string, init: RequestInit, timeoutMs: number): Promise<Response> {
    const headers = new Headers(init.headers);
    headers.set('authorization', `Bearer ${apiKey}`);
    const response = await fetch(`${apiBase}${path}`, {
      ...init,
      headers,
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok) {
      await response.body?.cancel();
      throw new ProviderError(
        `OpenAI request failed (${response.status})`,
        response.status,
        response.headers.get('x-request-id') ?? undefined,
      );
    }
    return response;
  }

  function jsonRequest(path: string, body: unknown, timeoutMs: number): Promise<Response> {
    return request(
      path,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      },
      timeoutMs,
    );
  }

  return {
    model,
    async embed(inputs, timeoutMs) {
      const response = await jsonRequest(
        '/v1/embeddings',
        { model, input: inputs, dimensions: embeddingDimensions },
        timeoutMs,
      );
      return parseVectors(await response.json(), inputs.length);
    },
    async submitBatch(requests) {
      const lines = requests.map(({ customId, text }) =>
        JSON.stringify({
          custom_id: customId,
          method: 'POST',
          url: '/v1/embeddings',
          body: { model, input: text, dimensions: embeddingDimensions },
        }),
      );
      const form = new FormData();
      form.set('purpose', 'batch');
      form.set('file', new Blob([lines.join('\n')], { type: 'application/jsonl' }), 'batch.jsonl');
      const uploaded = z
        .object({ id: z.string() })
        .parse(await (await request('/v1/files', { method: 'POST', body: form }, 60_000)).json());
      const batch = z.object({ id: z.string() }).parse(
        await (
          await jsonRequest(
            '/v1/batches',
            {
              input_file_id: uploaded.id,
              endpoint: '/v1/embeddings',
              completion_window: '24h',
            },
            30_000,
          )
        ).json(),
      );
      return batch.id;
    },
    async getBatch(batchId) {
      const batch = batchState.parse(
        await (
          await request(`/v1/batches/${encodeURIComponent(batchId)}`, { method: 'GET' }, 30_000)
        ).json(),
      );
      if (['failed', 'expired', 'cancelled'].includes(batch.status)) {
        return { state: 'failed', reason: batch.status };
      }
      if (batch.status !== 'completed') return { state: 'pending' };
      if (!batch.output_file_id) return { state: 'completed', results: [], failedLines: 0 };
      const output = await (
        await request(
          `/v1/files/${encodeURIComponent(batch.output_file_id)}/content`,
          { method: 'GET' },
          120_000,
        )
      ).text();
      const results: BatchResult[] = [];
      let failedLines = 0;
      for (const line of output.split('\n').filter((text) => text.trim() !== '')) {
        const result = parseOutputLine(line);
        if (result) results.push(result);
        else failedLines += 1;
      }
      return { state: 'completed', results, failedLines };
    },
  };
}

/** Embeds one query. A failure is logged and returns nothing so keyword and path retrieval still work. */
export async function tryEmbed(
  embed: Embed | undefined,
  text: string,
): Promise<number[] | undefined> {
  try {
    return await embed?.(text);
  } catch (error) {
    console.error('Agent Learnings query embedding failed', describeError(error));
    return undefined;
  }
}

export function queryEmbedder(provider: EmbeddingProvider): Embed {
  return async (text) => (await provider.embed([text], 5000))[0]!;
}
