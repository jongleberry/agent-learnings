import { afterEach, describe, expect, it, vi } from 'vitest';
import { geminiEmbeddings } from '../../server/gemini.mjs';

const model = 'gemini-embedding-001';
const vector = (first: number) => Array.from({ length: 1536 }, (_, index) => (index ? 0 : first));

afterEach(() => {
  vi.unstubAllGlobals();
});

function stubFetch(...responses: Response[]) {
  const fetch = vi.fn<typeof globalThis.fetch>();
  for (const response of responses) fetch.mockResolvedValueOnce(response);
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

const request = (text: string, taskType: string) => ({
  model: `models/${model}`,
  content: { parts: [{ text }] },
  taskType,
  outputDimensionality: 1536,
});

/** One gemini-embedding-2 request: the task is in the text, and there is no taskType. */
const inlineTask = (text: string) =>
  JSON.stringify({
    requests: [
      {
        model: 'models/gemini-embedding-2',
        content: { parts: [{ text }] },
        outputDimensionality: 1536,
      },
    ],
  });

describe('geminiEmbeddings', () => {
  it('embeds learnings as retrieval documents in one batch, in input order', async () => {
    const fetch = stubFetch(
      Response.json({ embeddings: [{ values: vector(1) }, { values: vector(2) }] }),
    );
    const provider = geminiEmbeddings('fixture-key', model);
    expect(provider.model).toBe(model);
    await expect(provider.embed(['first', 'second'], 1000)).resolves.toEqual([
      vector(1),
      vector(2),
    ]);
    const [url, init] = fetch.mock.calls[0]!;
    expect(url).toBe(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-embedding-001:batchEmbedContents',
    );
    expect(init?.method).toBe('POST');
    const headers = new Headers(init?.headers);
    expect(headers.get('x-goog-api-key')).toBe('fixture-key');
    expect(headers.get('content-type')).toBe('application/json');
    expect(init?.body).toBe(
      JSON.stringify({
        requests: [request('first', 'RETRIEVAL_DOCUMENT'), request('second', 'RETRIEVAL_DOCUMENT')],
      }),
    );
    expect(init?.signal).toBeInstanceOf(AbortSignal);
  });

  it('embeds a search query as a retrieval query', async () => {
    const fetch = stubFetch(Response.json({ embeddings: [{ values: vector(3) }] }));
    await geminiEmbeddings('fixture-key', model).embed(
      ['retry a charge'],
      1000,
      undefined,
      'query',
    );
    expect(fetch.mock.calls[0]![1]!.body).toBe(
      JSON.stringify({ requests: [request('retry a charge', 'RETRIEVAL_QUERY')] }),
    );
  });

  it('puts the task in the text for gemini-embedding-2, which refuses taskType', async () => {
    const fetch = stubFetch(
      Response.json({ embeddings: [{ values: vector(1) }] }),
      Response.json({ embeddings: [{ values: vector(2) }] }),
    );
    const provider = geminiEmbeddings('fixture-key', 'gemini-embedding-2');
    await provider.embed(['a learning'], 1000);
    await provider.embed(['retry a charge'], 1000, undefined, 'query');
    expect(fetch.mock.calls[0]![1]!.body).toBe(inlineTask('title: none | text: a learning'));
    expect(fetch.mock.calls[1]![1]!.body).toBe(
      inlineTask('task: search result | query: retry a charge'),
    );
  });

  it('cancels the request when the caller aborts', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(
      (_url, init) =>
        new Promise<Response>((_resolve, reject) => {
          init!.signal!.addEventListener('abort', () => reject(init!.signal!.reason), {
            once: true,
          });
        }),
    );
    vi.stubGlobal('fetch', fetch);
    const controller = new AbortController();
    const pending = geminiEmbeddings('fixture-key', model).embed(['a'], 60_000, controller.signal);
    const rejection = expect(pending).rejects.toThrow('closing');
    controller.abort(new Error('closing'));
    await rejection;
  });

  it('reports a bad API key as an auth failure, not a rejected input', async () => {
    stubFetch(
      new Response(
        '{"error":{"code":400,"status":"INVALID_ARGUMENT","details":[{"reason":"API_KEY_INVALID"}]}}',
        { status: 400 },
      ),
    );
    await expect(geminiEmbeddings('wrong', model).embed(['a'], 1000)).rejects.toMatchObject({
      status: 401,
      retryable: false,
      rejectedInput: false,
    });
  });

  it('keeps a plain 400 as a rejected input and passes other statuses through', async () => {
    stubFetch(
      new Response('{"error":{"code":400,"status":"INVALID_ARGUMENT"}}', { status: 400 }),
      new Response('busy', { status: 429, headers: { 'x-request-id': 'req_2' } }),
      new Response('{"error":{"code":402}}', { status: 402 }),
    );
    const provider = geminiEmbeddings('fixture-key', model);
    await expect(provider.embed(['a'], 1000)).rejects.toMatchObject({
      status: 400,
      rejectedInput: true,
    });
    await expect(provider.embed(['a'], 1000)).rejects.toMatchObject({
      status: 429,
      requestId: 'req_2',
      retryable: true,
    });
    await expect(provider.embed(['a'], 1000)).rejects.toMatchObject({
      status: 402,
      retryable: false,
    });
  });

  it('does not read a 400 for an unmet setup as a rejected input', async () => {
    stubFetch(
      new Response('{"error":{"code":400,"status":"FAILED_PRECONDITION"}}', { status: 400 }),
      new Response('not json', { status: 400 }),
    );
    const provider = geminiEmbeddings('fixture-key', model);
    for (let attempt = 0; attempt < 2; attempt++)
      // oxlint-disable-next-line no-await-in-loop -- one stubbed response each
      await expect(provider.embed(['a'], 1000)).rejects.toMatchObject({
        status: 412,
        retryable: false,
        rejectedInput: false,
      });
  });

  it('does not read an unreadable 400 as a rejected input', async () => {
    const body = new ReadableStream({
      start(controller) {
        controller.error(new Error('connection reset'));
      },
    });
    stubFetch(new Response(body, { status: 400 }));
    await expect(geminiEmbeddings('fixture-key', model).embed(['a'], 1000)).rejects.toMatchObject({
      status: 412,
      rejectedInput: false,
    });
  });

  it('rejects a wrong number of vectors and vectors of the wrong size', async () => {
    stubFetch(
      Response.json({ embeddings: [{ values: vector(1) }] }),
      Response.json({ embeddings: [{ values: [0, 1] }] }),
    );
    const provider = geminiEmbeddings('fixture-key', model);
    await expect(provider.embed(['a', 'b'], 1000)).rejects.toThrow('wrong number');
    await expect(provider.embed(['a'], 1000)).rejects.toThrow();
  });
});
