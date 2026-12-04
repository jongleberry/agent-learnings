import { afterEach, describe, expect, it, vi } from 'vitest';
import { ProviderError, describeError, queryEmbedder, tryEmbed } from '../../server/embeddings.mjs';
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

const page = () => Response.json({ data: [{ id: 'batch_x' }], has_more: true });
const line = (customId: string, status: number, body: unknown) =>
  JSON.stringify({ custom_id: customId, response: { status_code: status, body } });
const emptyList = () => Response.json({ data: [], has_more: false });

describe('batches', () => {
  it('uploads JSON lines and creates a 24 hour embeddings batch tagged with its submission', async () => {
    const fetch = stubFetch(
      emptyList(),
      Response.json({ id: 'file_1' }),
      Response.json({ id: 'batch_1' }),
    );
    const provider = openAIEmbeddings('fixture-key', model);
    await expect(
      provider.submitBatch([{ customId: 'a:1', text: 'one' }], 'submission-1'),
    ).resolves.toBe('batch_1');
    const [lookup, upload, create] = fetch.mock.calls;
    if (!lookup || !upload || !create) throw new Error('Expected three provider requests');
    expect(lookup[0]).toBe('https://api.openai.com/v1/batches?limit=100');
    expect(upload[0]).toBe('https://api.openai.com/v1/files');
    const form = upload[1]?.body;
    const file = form instanceof FormData ? form.get('file') : undefined;
    if (!(form instanceof FormData) || !(file instanceof File))
      throw new Error('Expected an upload');
    expect(form.get('purpose')).toBe('batch');
    expect(file.name).toBe('submission-1.jsonl');
    expect(form.get('expires_after[anchor]')).toBe('created_at');
    expect(form.get('expires_after[seconds]')).toBe('259200');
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
      metadata: { submission: 'submission-1' },
    });
  });

  it('returns the batch the provider already accepted instead of creating a second one', async () => {
    const fetch = stubFetch(
      Response.json({
        data: [{ id: 'batch_other', metadata: { submission: 'other' } }],
        has_more: true,
      }),
      Response.json({
        data: [
          { id: 'batch_none', metadata: null },
          { id: 'batch_accepted', metadata: { submission: 'submission-2' } },
        ],
        has_more: true,
      }),
    );
    const provider = openAIEmbeddings('fixture-key', model);
    await expect(provider.submitBatch([], 'submission-2')).resolves.toBe('batch_accepted');
    expect(fetch.mock.calls.map(([url]) => url)).toEqual([
      'https://api.openai.com/v1/batches?limit=100',
      'https://api.openai.com/v1/batches?limit=100&after=batch_other',
    ]);
  });

  it('creates nothing when the bounded lookup ends with more batches unread', async () => {
    const fetch = stubFetch(page(), page(), page(), page(), page());
    const provider = openAIEmbeddings('fixture-key', model);
    // An unread page could hold the accepted batch: creating one now could bill the inputs twice.
    await expect(provider.submitBatch([], 'submission-3')).rejects.toThrow(
      'Could not confirm whether submission submission-3 already exists',
    );
    expect(fetch).toHaveBeenCalledTimes(5);
  });

  it('stops the lookup when a page is empty even if the provider reports more', async () => {
    stubFetch(
      Response.json({ data: [], has_more: true }),
      Response.json({ id: 'file_1' }),
      Response.json({ id: 'batch_new' }),
    );
    const provider = openAIEmbeddings('fixture-key', model);
    await expect(provider.submitBatch([], 'submission-4')).resolves.toBe('batch_new');
  });

  it('deletes the uploaded file when the batch cannot be created, even if the delete fails', async () => {
    const fetch = stubFetch(
      emptyList(),
      Response.json({ id: 'file_1' }),
      new Response(null, { status: 500 }),
      new Response(null, { status: 500 }),
    );
    const provider = openAIEmbeddings('fixture-key', model);
    await expect(provider.submitBatch([], 'submission-5')).rejects.toMatchObject({ status: 500 });
    const remove = fetch.mock.calls[3]!;
    expect(remove[0]).toBe('https://api.openai.com/v1/files/file_1');
    expect(remove[1]?.method).toBe('DELETE');
  });

  it('reports pending and failed batches and names the result files of a finished one', async () => {
    stubFetch(
      Response.json({ status: 'in_progress' }),
      Response.json({ status: 'expired' }),
      Response.json({ status: 'cancelled' }),
      Response.json({ status: 'failed', output_file_id: 'file_out' }),
      Response.json({ status: 'expired', output_file_id: 'file_part' }),
      Response.json({ status: 'cancelled', error_file_id: 'file_err' }),
      Response.json({ status: 'completed', output_file_id: 'file_out', error_file_id: 'file_err' }),
      Response.json({ status: 'completed', output_file_id: null }),
    );
    const provider = openAIEmbeddings('fixture-key', model);
    await expect(provider.getBatch('b')).resolves.toEqual({ state: 'pending' });
    await expect(provider.getBatch('b')).resolves.toEqual({ state: 'failed', reason: 'expired' });
    await expect(provider.getBatch('b')).resolves.toEqual({ state: 'failed', reason: 'cancelled' });
    await expect(provider.getBatch('b')).resolves.toEqual({ state: 'failed', reason: 'failed' });
    // Results an expired or cancelled batch finished are already billed: collect them.
    await expect(provider.getBatch('b')).resolves.toEqual({
      state: 'completed',
      outputFileId: 'file_part',
      errorFileId: undefined,
    });
    await expect(provider.getBatch('b')).resolves.toEqual({
      state: 'completed',
      outputFileId: undefined,
      errorFileId: 'file_err',
    });
    await expect(provider.getBatch('b')).resolves.toEqual({
      state: 'completed',
      outputFileId: 'file_out',
      errorFileId: 'file_err',
    });
    await expect(provider.getBatch('b')).resolves.toEqual({
      state: 'completed',
      outputFileId: undefined,
      errorFileId: undefined,
    });
  });

  it('streams a result file line by line across chunk boundaries', async () => {
    const text = [
      line('a:1', 200, { data: [{ index: 0, embedding: vector(1) }] }),
      line('b:1', 400, { error: {} }),
      line('c:1', 200, { data: [] }),
      line('d:1', 500, null),
      JSON.stringify({ custom_id: 'e:1', response: null, error: { code: 'batch_expired' } }),
      'not json',
      JSON.stringify({ unrelated: true }),
      '',
      line('f:1', 200, { data: [{ index: 0, embedding: vector(2) }] }),
    ].join('\n');
    const split = Math.floor(text.length / 3);
    const encoder = new TextEncoder();
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        for (const part of [
          text.slice(0, split),
          text.slice(split, split * 2),
          text.slice(split * 2),
        ]) {
          controller.enqueue(encoder.encode(part));
        }
        controller.close();
      },
    });
    const fetch = stubFetch(new Response(body));
    const lines = [];
    for await (const item of openAIEmbeddings('fixture-key', model).readBatchFile('file_out')) {
      lines.push(item);
    }
    expect(lines).toEqual([
      { customId: 'a:1', embedding: vector(1) },
      { customId: 'b:1', permanent: true },
      { customId: 'c:1', permanent: false },
      { customId: 'd:1', permanent: false },
      { customId: 'e:1', permanent: false },
      { customId: 'f:1', embedding: vector(2) },
    ]);
    expect(fetch.mock.calls[0]![0]).toBe('https://api.openai.com/v1/files/file_out/content');
  });

  it('reads a result file that ends with a newline', async () => {
    const entry = JSON.stringify({
      custom_id: 'a:1',
      response: { status_code: 200, body: { data: [{ index: 0, embedding: vector(1) }] } },
    });
    stubFetch(new Response(`${entry}\n`));
    const lines = [];
    for await (const item of openAIEmbeddings('fixture-key', model).readBatchFile('file_out')) {
      lines.push(item);
    }
    expect(lines).toEqual([{ customId: 'a:1', embedding: vector(1) }]);
  });

  it('cancels a batch', async () => {
    const fetch = stubFetch(Response.json({ id: 'batch_1' }));
    await openAIEmbeddings('fixture-key', model).cancelBatch('batch_1');
    expect(fetch.mock.calls[0]![0]).toBe('https://api.openai.com/v1/batches/batch_1/cancel');
    expect(fetch.mock.calls[0]![1]?.method).toBe('POST');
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
    await expect(tryEmbed(embed, 'query')).resolves.toEqual({ embedding: vector(3), model });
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
