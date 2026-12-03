import { z } from 'zod';

const response = z.object({
  data: z.tuple([z.object({ embedding: z.array(z.number()).length(1536) })]),
});

export type Embed = (text: string) => Promise<number[]>;

export function openAIEmbeddings(apiKey: string): Embed {
  return async (input) => {
    const result = await fetch('https://api.openai.com/v1/embeddings', {
      method: 'POST',
      headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' },
      body: JSON.stringify({ model: 'text-embedding-3-small', input }),
      signal: AbortSignal.timeout(5000),
    });
    if (!result.ok) {
      await result.body?.cancel();
      throw new Error(`Embedding request failed (${result.status})`);
    }
    return response.parse(await result.json()).data[0].embedding;
  };
}

export async function tryEmbed(
  embed: Embed | undefined,
  text: string,
): Promise<number[] | undefined> {
  try {
    return await embed?.(text);
  } catch {
    // Embeddings are optional for path and keyword retrieval.
    return undefined;
  }
}
