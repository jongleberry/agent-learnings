import { z } from 'zod';
import { ProviderError, embeddingDimensions } from './embeddings.mjs';
import type { EmbeddingProvider, EmbeddingPurpose } from './embeddings.mjs';

const apiBase = 'https://generativelanguage.googleapis.com';
/** The most texts one `batchEmbedContents` request accepts. */
export const geminiMaxBatch = 100;
const taskTypes: Record<EmbeddingPurpose, string> = {
  document: 'RETRIEVAL_DOCUMENT',
  query: 'RETRIEVAL_QUERY',
};
const embeddingsBody = z.object({
  embeddings: z.array(z.object({ values: z.array(z.number()).length(embeddingDimensions) })),
});

/** Gemini answers a bad API key with a 400, which would otherwise read as a rejected input. */
async function failure(response: Response): Promise<ProviderError> {
  const text = await response.text().catch(() => '');
  const status =
    response.status === 400 && text.includes('API_KEY_INVALID') ? 401 : response.status;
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
  return {
    model,
    async embed(inputs, timeoutMs, signal, purpose = 'document') {
      const timeout = AbortSignal.timeout(timeoutMs);
      const response = await fetch(`${apiBase}/v1beta/${name}:batchEmbedContents`, {
        method: 'POST',
        headers: { 'x-goog-api-key': apiKey, 'content-type': 'application/json' },
        body: JSON.stringify({
          requests: inputs.map((text) => ({
            model: name,
            content: { parts: [{ text }] },
            taskType: taskTypes[purpose],
            outputDimensionality: embeddingDimensions,
          })),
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
