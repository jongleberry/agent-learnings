import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApi } from '../../server/api.mjs';
import { plainWords } from '../../server/search-words.mjs';
import {
  fixture,
  id,
  input,
  item,
  nextCursor,
  source,
  summary,
  targetId,
  token,
} from './api-fixture.mjs';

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

  it('counts the hard limits in characters, not UTF-16 code units', async () => {
    const hard = fixture(undefined, { title: 1000, description: 4000 });
    // One family emoji is one character and eight UTF-16 code units.
    const title = (length: number) =>
      hard.request('POST', '/v1/learnings', { ...input, title: '👨‍👩‍👧'.repeat(length) });
    expect((await title(1000)).status).toBe(201);
    const over = await title(1001);
    expect(over.status).toBe(400);
    expect(await over.json()).toEqual({
      error: 'Invalid request',
      issues: [{ path: ['title'], message: 'Use at most 1000 characters' }],
    });
    const description = (length: number) =>
      hard.request('POST', '/v1/learnings', { ...input, description: '😀'.repeat(length) });
    expect((await description(4000)).status).toBe(201);
    expect((await description(4001)).status).toBe(400);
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
      branches: [null],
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

  it('counts no search hits for a maintenance search', async () => {
    const { request, store } = fixture();
    const repository = input.repository;
    for (const filters of [
      { unusedSince: '2026-12-01' },
      { maxSearchHits: 0 },
      { maxReads: 3 },
      { order: 'leastUsed' },
    ]) {
      store.search.mockResolvedValueOnce({ results: [summary], next: null });
      // oxlint-disable-next-line no-await-in-loop -- each search is checked on its own
      expect((await request('POST', '/v1/search', { repository, ...filters })).status).toBe(200);
    }
    expect(store.search).toHaveBeenCalledTimes(4);
    expect(store.recordUsage).not.toHaveBeenCalled();
    store.search.mockResolvedValueOnce({ results: [summary], next: null });
    await request('POST', '/v1/search', { repository, order: 'relevance' });
    expect(store.recordUsage).toHaveBeenCalledExactlyOnceWith('search', [id]);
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
        branches: [null],
        archived: false,
        order: 'relevance',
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
      {
        ...search,
        semanticSearch: 'why',
        branches: [null],
        archived: false,
        order: 'relevance',
        limit: 10,
      },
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
        { order: 'leastUsed', since: '2026-12-01T00:00:00Z' },
        { order: 'leastUsed', semanticSearch: 'why' },
        { order: 'newest' },
        { maxSearchHits: -1 },
        { maxReads: 1.5 },
        { unusedSince: '2026-12-01T00:00:00Z' },
        { unusedSince: '2026-13-01' },
      ].map(
        async (filters) => (await request('POST', '/v1/search', { repository, ...filters })).status,
      ),
    );
    expect(statuses).toEqual(Array.from({ length: 19 }, () => 400));
    expect(store.search).not.toHaveBeenCalled();
    const accepted = await Promise.all(
      [
        { exactPaths: ['/server/*.sql'] },
        { contains: [' ab '] },
        { contains: ['😀😀😀'] },
        { since: '2026-12-01T00:00:00+02:00', textSearch: 'retry' },
        { archived: true },
        { order: 'leastUsed', textSearch: 'retry', unusedSince: '2026-12-01' },
        { maxSearchHits: 0, maxReads: 0 },
      ].map(
        async (filters) => (await request('POST', '/v1/search', { repository, ...filters })).status,
      ),
    );
    expect(accepted).toEqual([200, 200, 200, 200, 200, 200, 200]);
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
      { ...search, cursor, branches: [null], archived: false, order: 'relevance' },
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
