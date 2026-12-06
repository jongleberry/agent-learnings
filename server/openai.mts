import { z } from 'zod';
import { ProviderError } from './embeddings.mjs';
import type { EmbeddingProvider } from './embeddings.mjs';

const embeddingDimensions = 1536;
const apiBase = 'https://api.openai.com';
const embeddingsBody = z.object({
  data: z.array(
    z.object({ index: z.number(), embedding: z.array(z.number()).length(embeddingDimensions) }),
  ),
});

function parseVectors(body: unknown, count: number): number[][] {
  const { data } = embeddingsBody.parse(body);
  if (data.length !== count) throw new ProviderError('OpenAI returned a wrong number of vectors');
  return data.toSorted((a, b) => a.index - b.index).map(({ embedding }) => embedding);
}

export function openAIEmbeddings(apiKey: string, model: string): EmbeddingProvider {
  return {
    model,
    async embed(inputs, timeoutMs, signal) {
      const timeout = AbortSignal.timeout(timeoutMs);
      const response = await fetch(`${apiBase}/v1/embeddings`, {
        method: 'POST',
        headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' },
        body: JSON.stringify({ model, input: inputs, dimensions: embeddingDimensions }),
        signal: AbortSignal.any(signal ? [signal, timeout] : [timeout]),
      });
      if (!response.ok) {
        await response.body?.cancel();
        throw new ProviderError(
          `OpenAI request failed (${response.status})`,
          response.status,
          response.headers.get('x-request-id') ?? undefined,
        );
      }
      return parseVectors(await response.json(), inputs.length);
    },
  };
}
