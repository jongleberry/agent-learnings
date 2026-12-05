import { afterEach, describe, expect, it, vi } from 'vitest';
import { fixture, id, input, summary, targetId } from './api-fixture.mjs';

afterEach(() => vi.restoreAllMocks());

describe('usage counting', () => {
  it('counts a read only when a learning is fetched by id', async () => {
    const { request, store } = fixture();
    const endpoint = `/v1/learnings/${id}`;
    await request('GET', endpoint);
    expect(store.recordUsage).toHaveBeenCalledExactlyOnceWith('read', [id]);
    store.recordUsage.mockClear();
    expect((await request('GET', `${endpoint}?countUsage=false`)).status).toBe(200);
    expect(store.recordUsage).not.toHaveBeenCalled();
    expect((await request('GET', `${endpoint}?countUsage=no`)).status).toBe(400);
    expect((await request('GET', `${endpoint}?count=false`)).status).toBe(400);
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
      { countUsage: false },
    ]) {
      store.search.mockResolvedValueOnce({ results: [summary], next: null });
      // oxlint-disable-next-line no-await-in-loop -- each search is checked on its own
      expect((await request('POST', '/v1/search', { repository, ...filters })).status).toBe(200);
    }
    expect(store.search).toHaveBeenCalledTimes(5);
    expect(store.recordUsage).not.toHaveBeenCalled();
    store.search.mockResolvedValueOnce({ results: [summary], next: null });
    await request('POST', '/v1/search', { repository, order: 'relevance', countUsage: true });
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
});
