import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApi } from '../../server/api.mjs';
import { plainWords } from '../../server/search-words.mjs';
import type { Embed } from '../../server/embeddings.mjs';
import type { Learning, LearningInput } from '../../shared/contracts.mjs';

const id = '018f164f-2e8e-7fff-b000-000000000001';
const targetId = '018f164f-2e8e-7fff-b000-000000000002';
const source = { harness: 'codex', model: 'sol', sessionId: 'review-1' };
const input: LearningInput = {
  repository: 'vouchington/vouchington',
  paths: ['src/a/', 'src/b.ts'],
  title: 'Use transactions',
  markdown: 'Run the two writes in a transaction.',
  source,
};
const item: Learning = {
  ...input,
  id,
  version: 1,
  note: null,
  archived: false,
  machine: 'laptop',
  links: [],
  usage: { searchHits: 0, reads: 0, lastUsedAt: null },
};
const token = 'local-fixture-token-for-test';

function fixture(embed?: Embed) {
  const enqueueEmbed = vi.fn().mockResolvedValue(undefined);
  const store = {
    authenticate: vi.fn(async (value: string) => (value === token ? 'laptop' : null)),
    create: vi.fn().mockResolvedValue(item),
    get: vi.fn().mockResolvedValue(item),
    history: vi.fn().mockResolvedValue([item]),
    update: vi.fn().mockResolvedValue({ ...item, version: 2 }),
    archive: vi.fn().mockResolvedValue({ ...item, version: 2, archived: true }),
    link: vi.fn().mockResolvedValue(true),
    search: vi.fn().mockResolvedValue([item]),
    recordUsage: vi.fn().mockResolvedValue(undefined),
  };
  const app = createApi(store, { embed, enqueueEmbed });
  const request = async (method: string, path: string, body?: unknown) =>
    app.request(path, {
      method,
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  return { store, app, request, enqueueEmbed };
}

afterEach(() => vi.restoreAllMocks());

describe('REST contract', () => {
  it('creates without indexing when no queue is configured', async () => {
    const app = createApi(fixture().store);
    const result = await app.request('/v1/learnings', {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify(input),
    });
    expect(result.status).toBe(201);
  });

  it('exposes health and requires a valid machine token on API routes', async () => {
    const { app, request, store } = fixture();
    expect(await (await app.request('/health')).json()).toEqual({ status: 'ok' });
    expect((await app.request('/v1/search')).status).toBe(401);
    expect(store.authenticate).not.toHaveBeenCalled();
    const revocable = await app.request('/v1/search', {
      headers: { authorization: 'Bearer neither-valid-nor-known' },
    });
    expect(revocable.status).toBe(401);
    expect((await request('GET', '/v1/xyz')).status).toBe(404);
  });

  it('bounds bodies and rejects wrong media types, malformed JSON and invalid inputs', async () => {
    const { app, request } = fixture();
    const authorization = `Bearer ${token}`;
    const endpoint = '/v1/learnings';
    const text = await app.request(endpoint, {
      method: 'POST',
      headers: { authorization, 'content-type': 'text/plain' },
      body: 'x',
    });
    expect(text.status).toBe(415);
    const malformed = await app.request(endpoint, {
      method: 'POST',
      headers: { authorization, 'content-type': 'application/json' },
      body: '{',
    });
    expect(malformed.status).toBe(400);
    const oversized = await request('POST', endpoint, { ...input, markdown: 'x'.repeat(131072) });
    expect(oversized.status).toBe(413);
    const invalidPaths = await Promise.all(
      ['../private', '/absolute', 'src\\bad', 'src//double', '.'].map((path) =>
        request('POST', endpoint, { ...input, paths: [path] }),
      ),
    );
    expect(invalidPaths.map((result) => result.status)).toEqual([400, 400, 400, 400, 400]);
    const empty = await request('POST', endpoint, { ...input, markdown: ' ' });
    expect(empty.status).toBe(400);
  });

  it('returns suggestions, excludes the created ID and attributes the authenticated machine', async () => {
    const embed = vi.fn().mockResolvedValue({ embedding: [1, 2], model: 'test-model' });
    const { request, store, enqueueEmbed } = fixture(embed);
    const similar = { ...item, id: targetId };
    store.search.mockResolvedValue([similar]);
    const result = await request('POST', '/v1/learnings', {
      ...input,
      repository: 'Vouchington/Vouchington',
    });
    expect(result.status).toBe(201);
    expect(await result.json()).toEqual({
      learning: item,
      similar: [similar],
      similarity: 'keyword-only',
      indexing: 'pending',
    });
    expect(store.create).toHaveBeenCalledWith(input, 'laptop');
    // Suggestions on create are not usage.
    expect(store.recordUsage).not.toHaveBeenCalled();
    expect(enqueueEmbed).toHaveBeenCalledWith({ id, version: 1 });
    // Create never waits on an embedding: suggestions are keyword-only.
    expect(embed).not.toHaveBeenCalled();
    expect(store.search).toHaveBeenCalledWith({
      repository: input.repository,
      query: '"Use" "transactions"',
      mode: 'text',
      limit: 5,
      excludeId: id,
    });
  });

  it('confirms a committed creation with no suggestions when the suggestion lookup fails', async () => {
    const { request, store } = fixture();
    store.search.mockRejectedValueOnce(new Error('down'));
    const second = await request('POST', '/v1/learnings', input);
    expect(second.status).toBe(201);
    expect(await second.json()).toEqual({
      learning: item,
      similar: [],
      similarity: 'unavailable',
      indexing: 'pending',
    });
  });

  it('reads a learning and its history, and distinguishes missing records', async () => {
    const { request, store } = fixture();
    const endpoint = `/v1/learnings/${id}`;
    expect(await (await request('GET', endpoint)).json()).toEqual(item);
    expect(await (await request('GET', `${endpoint}/history`)).json()).toEqual([item]);
    store.get.mockResolvedValueOnce(null);
    expect((await request('GET', endpoint)).status).toBe(404);
    store.history.mockResolvedValueOnce([]);
    expect((await request('GET', `${endpoint}/history`)).status).toBe(404);
  });

  it('counts a read only when a learning is fetched by id', async () => {
    const { request, store } = fixture();
    const endpoint = `/v1/learnings/${id}`;
    await request('GET', endpoint);
    expect(store.recordUsage).toHaveBeenCalledExactlyOnceWith('read', [id]);
    store.recordUsage.mockClear();
    store.get.mockResolvedValueOnce(null);
    await request('GET', endpoint);
    await request('GET', `${endpoint}/history`);
    expect(store.recordUsage).not.toHaveBeenCalled();
  });

  it('counts every returned learning once per search, in any mode, and skips empty results', async () => {
    const other = { ...item, id: targetId };
    const base = { repository: input.repository, query: 'transactions', paths: ['src/a/b.ts'] };
    const counted = await Promise.all(
      ['path', 'text', 'semantic', 'hybrid'].map(async (mode) => {
        const { request, store } = fixture(
          vi.fn().mockResolvedValue({ embedding: [1, 2], model: 'test-model' }),
        );
        store.search.mockResolvedValue([item, other]);
        await request('POST', '/v1/search', { ...base, mode });
        return store.recordUsage.mock.calls;
      }),
    );
    expect(counted).toEqual(Array.from({ length: 4 }, () => [['search', [id, targetId]]]));

    const { request, store } = fixture();
    store.search.mockResolvedValue([]);
    await request('POST', '/v1/search', { ...base, mode: 'text' });
    expect(store.recordUsage).not.toHaveBeenCalled();
  });

  it('serves reads when counting usage fails', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { request, store } = fixture();
    store.recordUsage.mockRejectedValue(new Error('write failed'));
    const result = await request('GET', `/v1/learnings/${id}`);
    expect(result.status).toBe(200);
    expect(log).toHaveBeenCalledWith('Agent Learnings could not record usage', {
      kind: 'read',
      name: 'Error',
    });
  });

  it('reports conflicts and does not undo a successful revision when queueing fails', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { request, store, enqueueEmbed } = fixture();
    const endpoint = `/v1/learnings/${id}`;
    const update = { ...input, version: 1, note: 'Clarify the requirement' };
    const result = await request('PATCH', endpoint, update);
    expect(await result.json()).toMatchObject({ version: 2, indexing: 'pending' });
    expect(store.update).toHaveBeenCalledWith(id, 1, input, update.note, 'laptop');
    expect(enqueueEmbed).toHaveBeenCalledWith({ id, version: 2 });
    enqueueEmbed.mockRejectedValueOnce(new Error('queue unavailable'));
    expect(await (await request('PATCH', endpoint, update)).json()).toMatchObject({
      version: 2,
      indexing: 'pending',
    });
    expect(log).toHaveBeenCalledWith('Agent Learnings could not queue an embedding', {
      id,
      version: 2,
      name: 'Error',
    });
    store.update.mockResolvedValueOnce(null);
    expect((await request('PATCH', endpoint, update)).status).toBe(409);
  });

  it('records archive reasons and links while rejecting missing or self links', async () => {
    const { request, store } = fixture();
    const endpoint = `/v1/learnings/${id}`;
    const archive = { version: 1, note: 'Duplicate', source, relatedId: targetId };
    expect(await (await request('POST', `${endpoint}/archive`, archive)).json()).toMatchObject({
      archived: true,
    });
    expect(store.archive).toHaveBeenCalledWith(id, 1, 'Duplicate', source, 'laptop', targetId);
    expect(
      (await request('POST', `${endpoint}/archive`, { ...archive, relatedId: id })).status,
    ).toBe(400);
    store.archive.mockResolvedValueOnce(null);
    expect((await request('POST', `${endpoint}/archive`, archive)).status).toBe(409);
    const link = { targetId, reason: 'Related limitation', source };
    expect((await request('POST', `${endpoint}/links`, link)).status).toBe(201);
    expect(store.link).toHaveBeenCalledWith(id, targetId, link.reason, source, 'laptop');
    expect((await request('POST', `${endpoint}/links`, { ...link, targetId: id })).status).toBe(
      400,
    );
    store.link.mockResolvedValueOnce(false);
    expect((await request('POST', `${endpoint}/links`, link)).status).toBe(404);
  });

  it('rejects revision versions beyond the PostgreSQL integer range before persisting', async () => {
    const { request, store } = fixture();
    const endpoint = `/v1/learnings/${id}`;
    const version = 2_147_483_648;
    const update = { ...input, version, note: 'Clarify the requirement' };
    expect((await request('PATCH', endpoint, update)).status).toBe(400);
    const archive = { version, note: 'Duplicate', source };
    expect((await request('POST', `${endpoint}/archive`, archive)).status).toBe(400);
    expect(store.update).not.toHaveBeenCalled();
    expect(store.archive).not.toHaveBeenCalled();
  });

  it('trims the query for every mode but exact, and limits it after trimming', async () => {
    const embed = vi.fn().mockResolvedValue({ embedding: [1, 2], model: 'test-model' });
    const { request, store } = fixture(embed);
    const endpoint = '/v1/search';
    const base = { repository: input.repository, query: '  transactions  ' };
    expect((await request('POST', endpoint, { ...base, mode: 'semantic' })).status).toBe(200);
    expect(embed).toHaveBeenCalledWith('transactions');
    expect(store.search).toHaveBeenLastCalledWith(
      { ...base, query: 'transactions', mode: 'semantic', limit: 10 },
      { embedding: [1, 2], model: 'test-model' },
    );
    expect((await request('POST', endpoint, { ...base, mode: 'exact' })).status).toBe(200);
    expect(store.search).toHaveBeenLastCalledWith({ ...base, mode: 'exact', limit: 10 });
    const longest = 'a'.repeat(3000);
    const text = { repository: input.repository, mode: 'text' };
    expect((await request('POST', endpoint, { ...text, query: `${longest} ` })).status).toBe(200);
    expect((await request('POST', endpoint, { ...text, query: `${longest}a` })).status).toBe(400);
    // Exact mode keeps the spaces, so they count toward its limit.
    const exact = { repository: input.repository, mode: 'exact', query: `${longest} ` };
    expect((await request('POST', endpoint, exact)).status).toBe(400);
    // A path search needs no query, but one it is given must be valid.
    const paths = { repository: input.repository, mode: 'path', paths: ['src/a.ts'] };
    expect((await request('POST', endpoint, paths)).status).toBe(200);
    expect(store.search).toHaveBeenLastCalledWith({ ...paths, limit: 10 });
    expect((await request('POST', endpoint, { ...paths, query: '   ' })).status).toBe(400);
    expect((await request('POST', endpoint, { ...paths, query: `${longest}a` })).status).toBe(400);
    // The limit applies after trimming, however much padding surrounds the query.
    const padded = { ...text, query: `key${' '.repeat(12_000)}` };
    expect((await request('POST', endpoint, padded)).status).toBe(200);
  });

  it('keeps the file filter in hybrid search and degrades only hybrid to text', async () => {
    const enabled = fixture(vi.fn().mockResolvedValue({ embedding: [1, 2], model: 'test-model' }));
    const disabled = fixture();
    const endpoint = '/v1/search';
    const base = { repository: input.repository, query: 'transactions', paths: ['src/a/b.ts'] };
    expect(
      await (await enabled.request('POST', endpoint, { ...base, mode: 'hybrid' })).json(),
    ).toEqual({ results: [item], mode: 'hybrid' });
    expect(enabled.store.search).toHaveBeenCalledWith(
      { ...base, mode: 'hybrid', limit: 10 },
      { embedding: [1, 2], model: 'test-model' },
    );
    expect(
      await (await disabled.request('POST', endpoint, { ...base, mode: 'hybrid' })).json(),
    ).toMatchObject({ mode: 'text' });
    expect((await disabled.request('POST', endpoint, { ...base, mode: 'semantic' })).status).toBe(
      503,
    );
    expect((await enabled.request('POST', endpoint, { ...base, mode: 'semantic' })).status).toBe(
      200,
    );
    // Exact search matches the literal query: no embedding, even when a provider is configured.
    const embed = vi.fn();
    const literal = fixture(embed);
    expect(
      await (await literal.request('POST', endpoint, { ...base, mode: 'exact' })).json(),
    ).toEqual({ results: [item], mode: 'exact' });
    expect(embed).not.toHaveBeenCalled();
    expect(literal.store.search).toHaveBeenCalledWith({ ...base, mode: 'exact', limit: 10 });
    const modes = await Promise.all(
      ['path', 'text'].map(async (mode) =>
        (await disabled.request('POST', endpoint, { ...base, mode })).json(),
      ),
    );
    expect(modes).toMatchObject([{ mode: 'path' }, { mode: 'text' }]);
    expect(
      (await disabled.request('POST', endpoint, { repository: input.repository, mode: 'path' }))
        .status,
    ).toBe(400);
    expect(
      (await disabled.request('POST', endpoint, { repository: input.repository, mode: 'text' }))
        .status,
    ).toBe(400);
  });

  it('redacts internal errors from the response', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { request, store } = fixture();
    store.get.mockRejectedValueOnce(new Error('private details'));
    const result = await request('GET', `/v1/learnings/${id}`);
    expect(result.status).toBe(500);
    expect(await result.json()).toEqual({ error: 'Internal error' });
    expect(log).toHaveBeenCalledWith('Agent Learnings request failed', { name: 'Error' });
  });
});

it('quotes each word of a title for a keyword search, and drops operators and punctuation', () => {
  expect(plainWords('Avoid -force or "quoted" pushes')).toBe(
    '"Avoid" "force" "or" "quoted" "pushes"',
  );
  expect(plainWords('--- !!')).toBe('');
});
