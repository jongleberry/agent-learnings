import { afterEach, describe, expect, it, vi } from 'vitest';
import { fixture, id, input, item, nextCursor, summary } from './api-fixture.mjs';

afterEach(() => vi.restoreAllMocks());

describe('branch scope', () => {
  it('validates branch names and the branches filter', async () => {
    const { request, store } = fixture();
    const names = [
      '',
      ' ',
      'a b',
      'a\tb',
      'a\nb',
      'a\u007fb',
      'a'.repeat(256),
      '*',
      'feat/*',
      'a~1',
      'a^',
      'a:b',
      'a?',
      'a[b',
      'a\\b',
    ];
    const bad = await Promise.all(
      names.map(
        async (branch) => (await request('POST', '/v1/learnings', { ...input, branch })).status,
      ),
    );
    expect(bad).toEqual(names.map(() => 400));
    const created = await request('POST', '/v1/learnings', { ...input, branch: 'Feat/Mixed-Case' });
    expect(created.status).toBe(201);
    expect(store.create).toHaveBeenLastCalledWith(
      { ...input, branch: 'Feat/Mixed-Case' },
      'laptop',
    );
    const searches = [[], ['a b'], [''], Array.from({ length: 21 }, () => 'x'), 'all', [1], ['*']];
    const statuses = await Promise.all(
      searches.map(
        async (branches) =>
          (await request('POST', '/v1/search', { repository: input.repository, branches })).status,
      ),
    );
    expect(statuses).toEqual(searches.map(() => 400));
    const wildcard = await request('POST', '/v1/search', {
      repository: input.repository,
      branches: ['*'],
    });
    expect(await wildcard.json()).toMatchObject({
      issues: [
        {
          path: ['branches', 0],
          message: expect.stringContaining('pass branches: "*", not ["*"]'),
        },
      ],
    });
    const valid = await Promise.all(
      ['*', [null, 'feat/x'], ['feat/x']].map(
        async (branches) =>
          (await request('POST', '/v1/search', { repository: input.repository, branches })).status,
      ),
    );
    expect(valid).toEqual([200, 200, 200]);
    expect(store.search).toHaveBeenLastCalledWith(
      expect.objectContaining({ branches: ['feat/x'] }),
      undefined,
      undefined,
    );
  });

  it('suggests from the default branch and the new learning branch', async () => {
    const { request, store } = fixture();
    store.create.mockResolvedValueOnce({ ...item, branch: 'feat/x' });
    await request('POST', '/v1/learnings', { ...input, branch: 'feat/x' });
    expect(store.search).toHaveBeenCalledWith(
      expect.objectContaining({ branches: [null, 'feat/x'] }),
    );
  });

  it('rejects a cursor from a search with other branches', async () => {
    const { request, store } = fixture();
    store.search.mockResolvedValueOnce({
      results: [summary],
      next: { score: 0, specificity: 0, timeKey: '1', id },
    });
    const search = { repository: input.repository, branches: [null, 'feat/x'] };
    const cursor = await nextCursor(await request('POST', '/v1/search', search));
    const other = await Promise.all(
      [[null], ['feat/x'], '*'].map(
        async (branches) =>
          (await request('POST', '/v1/search', { ...search, branches, cursor })).status,
      ),
    );
    expect(other).toEqual([400, 400, 400]);
    const same = await request('POST', '/v1/search', { ...search, cursor });
    expect(same.status).toBe(200);
  });
});
