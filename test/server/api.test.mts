import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { createApi } from '../../server/api.mjs';
import { plainWords } from '../../server/search-words.mjs';
import type { Embed } from '../../server/embeddings.mjs';
import type { Learning, LearningInput, LearningSummary } from '../../shared/contracts.mjs';

const id = '018f164f-2e8e-7fff-b000-000000000001';
const targetId = '018f164f-2e8e-7fff-b000-000000000002';
const source = { harness: 'codex', model: 'sol', sessionId: 'review-1' };
const input: LearningInput = {
  repository: 'vouchington/vouchington',
  paths: ['/src/a/', '/src/b.ts'],
  title: 'Use transactions',
  description: 'Run paired writes in one transaction.',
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
  createdAt: '2026-12-04T10:00:00.000001+00:00',
  updatedAt: '2026-12-04T10:00:00.000001+00:00',
  links: [],
  usage: { searchHits: 0, reads: 0, lastUsedAt: null },
};
const summary: LearningSummary = {
  id,
  repository: input.repository,
  paths: input.paths,
  title: input.title,
  description: input.description,
  version: 1,
  archived: false,
  createdAt: item.createdAt,
  updatedAt: item.updatedAt,
  matchedPaths: [],
  links: [],
  usage: item.usage,
};
const token = 'local-fixture-token-for-test';
/** The next-page cursor of a search response. */
const nextCursor = async (response: Response) =>
  z.object({ nextCursor: z.string().nullable() }).parse(await response.json()).nextCursor;

function fixture(embed?: Embed, limits?: { title: number; description: number }) {
  const enqueueEmbed = vi.fn().mockResolvedValue(undefined);
  const store = {
    authenticate: vi.fn(async (value: string) => (value === token ? 'laptop' : null)),
    create: vi.fn().mockResolvedValue(item),
    get: vi.fn().mockResolvedValue(item),
    history: vi.fn().mockResolvedValue([item]),
    update: vi.fn().mockResolvedValue({ ...item, version: 2 }),
    archive: vi.fn().mockResolvedValue({ ...item, version: 2, archived: true }),
    link: vi.fn().mockResolvedValue(true),
    search: vi.fn().mockResolvedValue({ results: [summary], next: null }),
    recordUsage: vi.fn().mockResolvedValue(undefined),
  };
  const app = createApi(store, { embed, enqueueEmbed, limits });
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
      ['../private', 'src\\bad', 'src//double', '.', '/src/../x', ''].map((path) =>
        request('POST', endpoint, { ...input, paths: [path] }),
      ),
    );
    expect(invalidPaths.map((result) => result.status)).toEqual([400, 400, 400, 400, 400, 400]);
    expect((await request('POST', endpoint, { ...input, paths: [] })).status).toBe(400);
    const empty = await request('POST', endpoint, { ...input, markdown: ' ' });
    expect(empty.status).toBe(400);
    expect((await request('POST', endpoint, { ...input, description: ' ' })).status).toBe(400);
  });

  it('reads paths from the repository root and keeps globs and brackets', async () => {
    const { request, store } = fixture();
    const paths = ['src/a.ts', '/', 'docs/', '/server/sql/*.sql', 'app/[id]/page.tsx'];
    expect((await request('POST', '/v1/learnings', { ...input, paths })).status).toBe(201);
    expect(store.create).toHaveBeenCalledWith(
      { ...input, paths: ['/src/a.ts', '/', '/docs/', '/server/sql/*.sql', '/app/[id]/page.tsx'] },
      'laptop',
    );
  });

  it('caps titles and descriptions at the configured number of characters', async () => {
    const defaults = fixture();
    const long = (field: 'title' | 'description', length: number) =>
      defaults.request('POST', '/v1/learnings', { ...input, [field]: '😀'.repeat(length) });
    expect((await long('title', 100)).status).toBe(201);
    const title = await long('title', 101);
    expect(title.status).toBe(400);
    expect(await title.json()).toEqual({
      error: 'Invalid request',
      issues: [{ path: ['title'], message: 'Use at most 100 characters' }],
    });
    expect((await long('description', 500)).status).toBe(201);
    expect((await long('description', 501)).status).toBe(400);

    const custom = fixture(undefined, { title: 5, description: 10 });
    const update = { ...input, title: 'Too long', description: 'Also too long', version: 1 };
    const revised = await custom.request('PATCH', `/v1/learnings/${id}`, { ...update, note: 'n' });
    expect(await revised.json()).toEqual({
      error: 'Invalid request',
      issues: [
        { path: ['title'], message: 'Use at most 5 characters' },
        { path: ['description'], message: 'Use at most 10 characters' },
      ],
    });
    expect(custom.store.update).not.toHaveBeenCalled();
  });

  it('returns suggestions, excludes the created ID and attributes the authenticated machine', async () => {
    const embed = vi.fn().mockResolvedValue({ embedding: [1, 2], model: 'test-model' });
    const { request, store, enqueueEmbed } = fixture(embed);
    const similar = { ...summary, id: targetId };
    store.search.mockResolvedValue({ results: [similar], next: null });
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
      textSearch: '"Use" "transactions"',
      excludeIds: [id],
      limit: 5,
    });
  });

  it('suggests nothing for a title without words', async () => {
    const { request, store } = fixture();
    store.create.mockResolvedValueOnce({ ...item, title: '---' });
    const result = await request('POST', '/v1/learnings', { ...input, title: '---' });
    expect(await result.json()).toMatchObject({ similar: [], similarity: 'keyword-only' });
    expect(store.search).not.toHaveBeenCalled();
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

  it('counts every returned learning once per search and skips empty results', async () => {
    const { request, store } = fixture();
    store.search.mockResolvedValueOnce({
      results: [summary, { ...summary, id: targetId }],
      next: null,
    });
    await request('POST', '/v1/search', { repository: input.repository });
    expect(store.recordUsage).toHaveBeenCalledExactlyOnceWith('search', [id, targetId]);
    store.recordUsage.mockClear();
    store.search.mockResolvedValueOnce({ results: [], next: null });
    await request('POST', '/v1/search', { repository: input.repository });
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

  it('passes every filter to the store with defaults, and reports no ranking', async () => {
    const embed = vi.fn();
    const { request, store } = fixture(embed);
    const filters = {
      repository: 'Vouchington/Vouchington',
      paths: ['src/a.ts', '/docs/'],
      contains: ['idempotency_key'],
      excludeIds: [targetId],
    };
    const result = await request('POST', '/v1/search', filters);
    expect(await result.json()).toEqual({ results: [summary], nextCursor: null, ranking: [] });
    expect(store.search).toHaveBeenCalledWith(
      {
        ...filters,
        repository: input.repository,
        paths: ['/src/a.ts', '/docs/'],
        archived: false,
        limit: 10,
      },
      undefined,
      undefined,
    );
    expect(embed).not.toHaveBeenCalled();
  });

  it('ranks by text and meaning, and drops meaning when the query cannot be embedded', async () => {
    const vectors = { embedding: [1, 2], model: 'test-model' };
    const enabled = fixture(vi.fn().mockResolvedValue(vectors));
    const search = { repository: input.repository, textSearch: 'retry', semanticSearch: ' why ' };
    const ranked = await enabled.request('POST', '/v1/search', search);
    expect(await ranked.json()).toMatchObject({ ranking: ['text', 'semantic'] });
    expect(enabled.store.search).toHaveBeenCalledWith(
      { ...search, semanticSearch: 'why', archived: false, limit: 10 },
      vectors,
      undefined,
    );
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const failing = fixture(vi.fn().mockRejectedValue(new Error('provider down')));
    const degraded = await failing.request('POST', '/v1/search', search);
    expect(await degraded.json()).toMatchObject({ ranking: ['text'] });
    expect(log).toHaveBeenCalledWith('Agent Learnings query embedding failed', { name: 'Error' });
    const disabled = fixture();
    const semantic = { repository: input.repository, semanticSearch: 'why' };
    expect(await (await disabled.request('POST', '/v1/search', semantic)).json()).toMatchObject({
      ranking: [],
    });
  });

  it('validates filter combinations and sizes', async () => {
    const { request, store } = fixture();
    const repository = input.repository;
    const statuses = await Promise.all(
      [
        { paths: ['/a.ts'], exactPaths: ['/'] },
        { since: '2026-12-01T00:00:00Z', semanticSearch: 'why' },
        { contains: ['ab'] },
        { contains: ['😀😀'] },
        { contains: [] },
        { paths: ['/server/*.sql'] },
        { paths: [] },
        { textSearch: '   ' },
        { textSearch: 'a'.repeat(3001) },
        { since: 'yesterday' },
        { limit: 51 },
        { mode: 'text' },
      ].map(
        async (filters) => (await request('POST', '/v1/search', { repository, ...filters })).status,
      ),
    );
    expect(statuses).toEqual(Array.from({ length: 12 }, () => 400));
    expect(store.search).not.toHaveBeenCalled();
    const accepted = await Promise.all(
      [
        { exactPaths: ['/server/*.sql'] },
        { contains: [' ab '] },
        { contains: ['😀😀😀'] },
        { since: '2026-12-01T00:00:00+02:00', textSearch: 'retry' },
        { archived: true },
      ].map(
        async (filters) => (await request('POST', '/v1/search', { repository, ...filters })).status,
      ),
    );
    expect(accepted).toEqual([200, 200, 200, 200, 200]);
  });

  it('continues a search from its cursor with the same filters and ranking', async () => {
    const vectors = { embedding: [1, 2], model: 'test-model' };
    const embed = vi.fn().mockResolvedValue(vectors);
    const { request, store } = fixture(embed);
    const position = {
      score: 0.032_786_885_245_901_64,
      specificity: 8,
      timeKey: '1733306400.000001',
      id,
    };
    store.search.mockResolvedValueOnce({ results: [summary], next: position });
    const search = { repository: input.repository, semanticSearch: 'why', limit: 1 };
    const cursor = await nextCursor(await request('POST', '/v1/search', search));
    expect(cursor).toEqual(expect.any(String));
    const second = await request('POST', '/v1/search', { ...search, cursor });
    expect(await second.json()).toEqual({
      results: [summary],
      nextCursor: null,
      ranking: ['semantic'],
    });
    expect(store.search).toHaveBeenLastCalledWith(
      { ...search, cursor, archived: false },
      vectors,
      position,
    );

    // A cursor only continues the search that issued it.
    const other = await request('POST', '/v1/search', {
      ...search,
      semanticSearch: 'something else',
      cursor,
    });
    expect(other.status).toBe(400);
    expect(await other.json()).toEqual({
      error: 'The cursor belongs to a search with other filters',
    });
    const invalid = await Promise.all(
      ['not a cursor', Buffer.from('{"f":1}').toString('base64url')].map(
        async (invalidCursor) =>
          (await request('POST', '/v1/search', { ...search, cursor: invalidCursor })).status,
      ),
    );
    expect(invalid).toEqual([400, 400]);

    // A page ranked by meaning cannot continue without it.
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    embed.mockRejectedValueOnce(new Error('provider down'));
    const unavailable = await request('POST', '/v1/search', {
      ...search,
      cursor,
    });
    expect(unavailable.status).toBe(503);
    expect(log).toHaveBeenCalled();
  });

  it('keeps a first page ranked without meaning that way on later pages', async () => {
    // The first page has no provider, so its ranking has no meaning.
    const unranked = fixture();
    const position = { score: 0, specificity: 0, timeKey: '1733306400.5', id };
    unranked.store.search.mockResolvedValueOnce({ results: [summary], next: position });
    const search = { repository: input.repository, semanticSearch: 'why' };
    const cursor = await nextCursor(await unranked.request('POST', '/v1/search', search));
    const embed = vi.fn();
    const { request, store } = fixture(embed);
    const next = await request('POST', '/v1/search', { ...search, cursor });
    expect(await next.json()).toMatchObject({ ranking: [] });
    expect(embed).not.toHaveBeenCalled();
    expect(store.search).toHaveBeenCalledWith(expect.anything(), undefined, position);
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
