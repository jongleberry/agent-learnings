import { Pool } from 'pg';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ProviderError, describeError, queryEmbedder, tryEmbed } from '../../server/embeddings.mjs';
import type { EmbeddingProvider } from '../../server/embeddings.mjs';
import { openAIEmbeddings } from '../../server/openai.mjs';

const model = 'text-embedding-3-small';
const vector = (first: number) => Array.from({ length: 1536 }, (_, index) => (index ? 0 : first));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function stubFetch(...responses: Response[]) {
  const fetch = vi.fn<typeof globalThis.fetch>();
  for (const response of responses) fetch.mockResolvedValueOnce(response);
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

describe('embed', () => {
  it('sends every input in one request and returns vectors in input order', async () => {
    const fetch = stubFetch(
      Response.json({
        data: [
          { index: 1, embedding: vector(2) },
          { index: 0, embedding: vector(1) },
        ],
      }),
    );
    const provider = openAIEmbeddings('fixture-key', model);
    await expect(provider.embed(['first', 'second'], 1000)).resolves.toEqual([
      vector(1),
      vector(2),
    ]);
    const [url, init] = fetch.mock.calls[0]!;
    expect(url).toBe('https://api.openai.com/v1/embeddings');
    expect(init?.method).toBe('POST');
    const headers = new Headers(init?.headers);
    expect(headers.get('authorization')).toBe('Bearer fixture-key');
    expect(headers.get('content-type')).toBe('application/json');
    expect(init?.body).toBe(
      JSON.stringify({ model, input: ['first', 'second'], dimensions: 1536 }),
    );
    expect(init?.signal).toBeInstanceOf(AbortSignal);
  });

  it('cancels the request when the caller aborts,', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>((_url, init) => {
      return new Promise<Response>((_resolve, reject) => {
        init!.signal!.addEventListener('abort', () => reject(init!.signal!.reason), { once: true });
      });
    });
    vi.stubGlobal('fetch', fetch);
    const provider = openAIEmbeddings('fixture-key', model);
    const controller = new AbortController();
    const pending = provider.embed(['a'], 60_000, controller.signal);
    const rejection = expect(pending).rejects.toThrow('closing');
    controller.abort(new Error('closing'));
    await rejection;
    expect(fetch.mock.calls[0]![1]!.signal).not.toBe(controller.signal);
  });

  it('rejects provider errors, wrong vector counts, and invalid vectors', async () => {
    stubFetch(
      new Response('unavailable', { status: 503, headers: { 'x-request-id': 'req_1' } }),
      Response.json({ data: [{ index: 0, embedding: vector(1) }] }),
      Response.json({ data: [{ index: 0, embedding: [0] }] }),
    );
    const provider = openAIEmbeddings('fixture-key', model);
    await expect(provider.embed(['a'], 1000)).rejects.toMatchObject({
      status: 503,
      requestId: 'req_1',
      retryable: true,
    });
    await expect(provider.embed(['a', 'b'], 1000)).rejects.toThrow('wrong number');
    await expect(provider.embed(['a'], 1000)).rejects.toThrow();
  });
});

describe('ProviderError', () => {
  it('retries rate limits, timeouts, conflicts, and server errors but not invalid requests', () => {
    const retryable = [undefined, 408, 409, 429, 500, 503].map(
      (status) => new ProviderError('failed', status).retryable,
    );
    expect(retryable).toEqual([true, true, true, true, true, true]);
    expect([400, 401, 404].map((status) => new ProviderError('failed', status).retryable)).toEqual([
      false,
      false,
      false,
    ]);
  });

  it('treats only a 400 as the provider rejecting the input', () => {
    expect(
      [400, 401, 429, undefined].map((status) => new ProviderError('x', status).rejectedInput),
    ).toEqual([true, false, false, false]);
  });
});

describe('query embedding', () => {
  it('embeds one query and degrades to nothing when the provider fails', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    stubFetch(
      Response.json({ data: [{ index: 0, embedding: vector(3) }] }),
      new Response(null, { status: 429 }),
    );
    const uncachedPool = new Pool();
    vi.spyOn(uncachedPool, 'query').mockRejectedValue(new Error('cache offline'));
    const embed = queryEmbedder(openAIEmbeddings('fixture-key', model), uncachedPool);
    await expect(tryEmbed(embed, 'query')).resolves.toEqual({ embedding: vector(3), model });
    await expect(tryEmbed(embed, 'query')).resolves.toBeUndefined();
    await expect(tryEmbed(undefined, 'query')).resolves.toBeUndefined();
    expect(log).toHaveBeenCalledWith('Agent Learnings query embedding failed', {
      name: 'ProviderError',
      status: 429,
      requestId: undefined,
    });
  });

  it('asks the provider for a query embedding', async () => {
    const embed = vi.fn<EmbeddingProvider['embed']>().mockResolvedValue([vector(4)]);
    const uncachedPool = new Pool();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(uncachedPool, 'query').mockRejectedValue(new Error('cache offline'));
    await queryEmbedder({ model, embed }, uncachedPool)('retry a charge');
    expect(embed).toHaveBeenCalledWith(['retry a charge'], 5000, undefined, 'query');
  });

  it('describes failures without their messages', () => {
    expect(describeError(new TypeError('secret detail'))).toEqual({ name: 'TypeError' });
    expect(describeError('text')).toEqual({ name: 'UnknownError' });
  });
});
