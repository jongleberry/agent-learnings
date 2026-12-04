import { z } from 'zod';
import { ProviderError } from './embeddings.mjs';
import type { BatchLine, BatchRequest, EmbeddingProvider } from './embeddings.mjs';

const embeddingDimensions = 1536;
const apiBase = 'https://api.openai.com';
const embeddingVector = z.array(z.number()).length(embeddingDimensions);
const embeddingsBody = z.object({
  data: z.array(z.object({ index: z.number(), embedding: embeddingVector })),
});
const idBody = z.object({ id: z.string() });
const batchState = z.object({
  status: z.string(),
  output_file_id: z.string().nullish(),
  error_file_id: z.string().nullish(),
});
const batchList = z.object({
  data: z.array(z.object({ id: z.string(), metadata: z.record(z.string(), z.string()).nullish() })),
  has_more: z.boolean().optional(),
});
const batchOutputLine = z.object({
  custom_id: z.string(),
  response: z.object({ status_code: z.number(), body: z.unknown() }).nullish(),
});
// Batches the lookup walks back through, newest first, to find one accepted before a lost reply.
const lookupPages = 5;
// A batch input file is deleted after this long if the application never removes it.
const inputFileTtlSeconds = 3 * 24 * 60 * 60;

/** One line of a Batch API output or error file; a line that is not JSON for a request is skipped. */
function parseBatchLine(line: string): BatchLine | undefined {
  let value: unknown;
  try {
    value = JSON.parse(line);
  } catch {
    return undefined;
  }
  const parsed = batchOutputLine.safeParse(value);
  if (!parsed.success) return undefined;
  const { custom_id: customId, response } = parsed.data;
  const vector =
    response?.status_code === 200
      ? embeddingsBody.safeParse(response.body).data?.data[0]
      : undefined;
  return vector
    ? { customId, embedding: vector.embedding }
    : { customId, permanent: response?.status_code === 400 };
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

  /** The batch already created for this submission, if any: the first attempt may have been accepted. */
  async function findSubmission(submissionId: string): Promise<string | undefined> {
    let after = '';
    for (let page = 0; page < lookupPages; page += 1) {
      const query = `limit=100${after ? `&after=${encodeURIComponent(after)}` : ''}`;
      // oxlint-disable-next-line no-await-in-loop -- pages are read newest first and stop at the match
      const response = await request(`/v1/batches?${query}`, { method: 'GET' }, 30_000);
      // oxlint-disable-next-line no-await-in-loop -- see above
      const listed = batchList.parse(await response.json());
      const match = listed.data.find((batch) => batch.metadata?.submission === submissionId);
      if (match) return match.id;
      const last = listed.data.at(-1);
      if (!listed.has_more || !last) return undefined;
      after = last.id;
    }
    // Not proof that no batch exists: creating one now could bill the same inputs twice. The job
    // fails and retries; the reservation stays until a lookup confirms either outcome.
    throw new Error(`Could not confirm whether submission ${submissionId} already exists`);
  }

  async function uploadBatchFile(requests: BatchRequest[], name: string): Promise<string> {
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
    form.set('expires_after[anchor]', 'created_at');
    form.set('expires_after[seconds]', String(inputFileTtlSeconds));
    form.set('file', new Blob([lines.join('\n')], { type: 'application/jsonl' }), name);
    const response = await request('/v1/files', { method: 'POST', body: form }, 60_000);
    return idBody.parse(await response.json()).id;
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
    async submitBatch(requests, submissionId) {
      const existing = await findSubmission(submissionId);
      if (existing) return existing;
      const fileId = await uploadBatchFile(requests, `${submissionId}.jsonl`);
      try {
        const response = await jsonRequest(
          '/v1/batches',
          {
            input_file_id: fileId,
            endpoint: '/v1/embeddings',
            completion_window: '24h',
            metadata: { submission: submissionId },
          },
          30_000,
        );
        return idBody.parse(await response.json()).id;
      } catch (error) {
        // Learning text must not stay in OpenAI Files after a failed submission.
        await request(
          `/v1/files/${encodeURIComponent(fileId)}`,
          { method: 'DELETE' },
          30_000,
        ).catch(() => undefined);
        throw error;
      }
    },
    async getBatch(batchId) {
      const response = await request(
        `/v1/batches/${encodeURIComponent(batchId)}`,
        { method: 'GET' },
        30_000,
      );
      const batch = batchState.parse(await response.json());
      const files = Boolean(batch.output_file_id ?? batch.error_file_id);
      // An expired or cancelled batch can still carry the results it finished, already billed:
      // collect them, and only the inputs without a result go back to direct embedding.
      const ended = ['expired', 'cancelled'].includes(batch.status);
      if (batch.status === 'failed' || (ended && !files)) {
        return { state: 'failed', reason: batch.status };
      }
      if (batch.status !== 'completed' && !ended) return { state: 'pending' };
      return {
        state: 'completed',
        outputFileId: batch.output_file_id ?? undefined,
        errorFileId: batch.error_file_id ?? undefined,
      };
    },
    async *readBatchFile(fileId) {
      const response = await request(
        `/v1/files/${encodeURIComponent(fileId)}/content`,
        { method: 'GET' },
        600_000,
      );
      let rest = '';
      for await (const chunk of response.body!.pipeThrough(new TextDecoderStream())) {
        const lines = (rest + chunk).split('\n');
        rest = lines.pop()!;
        for (const text of lines) {
          const line = parseBatchLine(text);
          if (line) yield line;
        }
      }
      const last = parseBatchLine(rest);
      if (last) yield last;
    },
    async cancelBatch(batchId) {
      await request(
        `/v1/batches/${encodeURIComponent(batchId)}/cancel`,
        { method: 'POST' },
        30_000,
      );
    },
  };
}
