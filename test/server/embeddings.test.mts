import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ProviderError,
  describeError,
  openAIEmbeddings,
  queryEmbedder,
  tryEmbed,
} from '../../server/embeddings.mjs';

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
});

describe('batches', () => {
  it('uploads JSON lines and creates a 24 hour embeddings batch', async () => {
    const fetch = stubFetch(Response.json({ id: 'file_1' }), Response.json({ id: 'batch_1' }));
    const provider = openAIEmbeddings('fixture-key', model);
    await expect(provider.submitBatch([{ customId: 'a:1', text: 'one' }])).resolves.toBe('batch_1');
    const [upload, create] = fetch.mock.calls;
    if (!upload || !create) throw new Error('Expected two provider requests');
    expect(upload[0]).toBe('https://api.openai.com/v1/files');
    const form = upload[1]?.body;
    const file = form instanceof FormData ? form.get('file') : undefined;
    if (!(form instanceof FormData) || !(file instanceof Blob))
      throw new Error('Expected an upload');
    expect(form.get('purpose')).toBe('batch');
    expect(await file.text()).toBe(
      JSON.stringify({
        custom_id: 'a:1',
        method: 'POST',
        url: '/v1/embeddings',
        body: { model, input: 'one', dimensions: 1536 },
      }),
    );
    expect(create[0]).toBe('https://api.openai.com/v1/batches');
    const createBody = create[1]?.body;
    if (typeof createBody !== 'string') throw new Error('Expected a JSON body');
    expect(JSON.parse(createBody)).toEqual({
      input_file_id: 'file_1',
      endpoint: '/v1/embeddings',
      completion_window: '24h',
    });
  });

  it('reports pending and failed batches', async () => {
    stubFetch(
      Response.json({ status: 'in_progress' }),
      Response.json({ status: 'expired' }),
      Response.json({ status: 'cancelled' }),
    );
    const provider = openAIEmbeddings('fixture-key', model);
    await expect(provider.getBatch('b')).resolves.toEqual({ state: 'pending' });
    await expect(provider.getBatch('b')).resolves.toEqual({ state: 'failed', reason: 'expired' });
    await expect(provider.getBatch('b')).resolves.toEqual({ state: 'failed', reason: 'cancelled' });
  });

  it('reads results from the output file and counts lines without a vector', async () => {
    const ok = (
      customId: string,
      status = 200,
      body: unknown = { data: [{ index: 0, embedding: vector(1) }] },
    ) => JSON.stringify({ custom_id: customId, response: { status_code: status, body } });
    const output = [
      ok('a:1'),
      ok('b:1', 400, { error: {} }),
      ok('c:1', 200, { data: [] }),
      JSON.stringify({ custom_id: 'd:1', response: null, error: { code: 'x' } }),
      'not json',
      JSON.stringify({ unrelated: true }),
      '',
    ].join('\n');
    const fetch = stubFetch(
      Response.json({ status: 'completed', output_file_id: 'file_out' }),
      new Response(output),
      Response.json({ status: 'completed', output_file_id: null }),
    );
    const provider = openAIEmbeddings('fixture-key', model);
    await expect(provider.getBatch('batch_1')).resolves.toEqual({
      state: 'completed',
      results: [{ customId: 'a:1', embedding: vector(1) }],
      failedLines: 5,
    });
    expect(fetch.mock.calls[1]![0]).toBe('https://api.openai.com/v1/files/file_out/content');
    await expect(provider.getBatch('batch_2')).resolves.toEqual({
      state: 'completed',
      results: [],
      failedLines: 0,
    });
  });
});

describe('query embedding', () => {
  it('embeds one query and degrades to nothing when the provider fails', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    stubFetch(
      Response.json({ data: [{ index: 0, embedding: vector(3) }] }),
      new Response(null, { status: 429 }),
    );
    const embed = queryEmbedder(openAIEmbeddings('fixture-key', model));
    await expect(tryEmbed(embed, 'query')).resolves.toEqual(vector(3));
    await expect(tryEmbed(embed, 'query')).resolves.toBeUndefined();
    await expect(tryEmbed(undefined, 'query')).resolves.toBeUndefined();
    expect(log).toHaveBeenCalledWith('Agent Learnings query embedding failed', {
      name: 'ProviderError',
      status: 429,
      requestId: undefined,
    });
  });

  it('describes failures without their messages', () => {
    expect(describeError(new TypeError('secret detail'))).toEqual({ name: 'TypeError' });
    expect(describeError('text')).toEqual({ name: 'UnknownError' });
  });
});
