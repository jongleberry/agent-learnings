import { afterEach, expect, it, vi } from 'vitest';
import { openAIEmbeddings, tryEmbed } from '../../server/embeddings.mjs';

afterEach(() => vi.unstubAllGlobals());

it('requests a bounded embedding from the configured model', async () => {
  const embedding = Array.from({ length: 1536 }, () => 0);
  const fetch = vi.fn().mockResolvedValue(Response.json({ data: [{ embedding }] }));
  vi.stubGlobal('fetch', fetch);
  await expect(openAIEmbeddings('fixture-key')('Markdown')).resolves.toEqual(embedding);
  expect(fetch).toHaveBeenCalledWith('https://api.openai.com/v1/embeddings', {
    method: 'POST',
    headers: { authorization: 'Bearer fixture-key', 'content-type': 'application/json' },
    body: '{"model":"text-embedding-3-small","input":"Markdown"}',
    signal: expect.any(AbortSignal),
  });
});

it('makes remote failures and invalid embeddings available to the fallback', async () => {
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(new Response('unavailable', { status: 503 }))
    .mockResolvedValueOnce(new Response(null, { status: 429 }))
    .mockResolvedValueOnce(Response.json({ data: [{ embedding: [0] }] }));
  vi.stubGlobal('fetch', fetch);
  const embed = openAIEmbeddings('fixture-key');
  await expect(embed('text')).rejects.toThrow('(503)');
  await expect(tryEmbed(embed, 'text')).resolves.toBeUndefined();
  await expect(tryEmbed(embed, 'text')).resolves.toBeUndefined();
  await expect(tryEmbed(undefined, 'text')).resolves.toBeUndefined();
});
