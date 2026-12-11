import { z } from 'zod';
import { ProviderError, embeddingDimensions } from './embeddings.mjs';
import type { EmbeddingProvider, EmbeddingPurpose } from './embeddings.mjs';

const apiBase = 'https://generativelanguage.googleapis.com';
/** The most texts one `batchEmbedContents` request accepts. */
export const geminiMaxBatch = 100;
/** Task types for `gemini-embedding-001` and earlier models. */
const taskTypes: Record<EmbeddingPurpose, string> = {
  document: 'RETRIEVAL_DOCUMENT',
  query: 'RETRIEVAL_QUERY',
};
/**
 * `gemini-embedding-2` refuses `taskType` and reads the task from the text instead, in the format
 * its documentation gives for retrieval. A learning's text has its title inside, so none is named.
 */
const taskPrefixes: Record<EmbeddingPurpose, (text: string) => string> = {
  document: (text) => `title: none | text: ${text}`,
  query: (text) => `task: search result | query: ${text}`,
};
const embeddingsBody = z.object({
  embeddings: z.array(z.object({ values: z.array(z.number()).length(embeddingDimensions) })),
});
const errorBody = z.object({
  error: z.object({
    status: z.string().optional(),
    details: z.array(z.object({ reason: z.string().optional() })).optional(),
  }),
});

/**
 * Gemini answers with 400 for more than a bad input: a bad API key (`API_KEY_INVALID`) and a setup
 * the account does not meet (`FAILED_PRECONDITION`) do too. Only an `INVALID_ARGUMENT` that is not
 * about the key stays a 400, the status the worker reads as a rejected input; the key becomes 401,
 * and any other 400 becomes 412, neither of which is retried or marks a learning.
 */
async function failure(response: Response): Promise<ProviderError> {
  let status = response.status;
  if (status === 400) {
    const parsed = errorBody.safeParse(await response.json().catch(() => null));
    const error = parsed.success ? parsed.data.error : undefined;
    if (error?.details?.some(({ reason }) => reason === 'API_KEY_INVALID')) status = 401;
    else if (error?.status !== 'INVALID_ARGUMENT') status = 412;
  } else {
    await response.body?.cancel();
  }
  return new ProviderError(
    `Gemini request failed (${response.status})`,
    status,
    response.headers.get('x-request-id') ?? undefined,
  );
}

/**
 * Embeds through the Gemini API's `batchEmbedContents`, at the 1536 dimensions the database stores.
 * Learnings are embedded as retrieval documents and search queries as retrieval queries.
 */
export function geminiEmbeddings(apiKey: string, model: string): EmbeddingProvider {
  const name = `models/${model}`;
  const inline = model.startsWith('gemini-embedding-2');
  return {
    model,
    async embed(inputs, timeoutMs, signal, purpose = 'document') {
      const timeout = AbortSignal.timeout(timeoutMs);
      const response = await fetch(`${apiBase}/v1beta/${name}:batchEmbedContents`, {
        method: 'POST',
        headers: { 'x-goog-api-key': apiKey, 'content-type': 'application/json' },
        body: JSON.stringify({
          requests: inputs.map((text) =>
            inline
              ? {
                  model: name,
                  content: { parts: [{ text: taskPrefixes[purpose](text) }] },
                  outputDimensionality: embeddingDimensions,
                }
              : {
                  model: name,
                  content: { parts: [{ text }] },
                  taskType: taskTypes[purpose],
                  outputDimensionality: embeddingDimensions,
                },
          ),
        }),
        signal: AbortSignal.any(signal ? [signal, timeout] : [timeout]),
      });
      if (!response.ok) throw await failure(response);
      const { embeddings } = embeddingsBody.parse(await response.json());
      if (embeddings.length !== inputs.length)
        throw new ProviderError('Gemini returned a wrong number of vectors');
      return embeddings.map(({ values }) => values);
    },
  };
}
