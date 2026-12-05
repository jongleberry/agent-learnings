import { describe, expect, it } from 'vitest';
import { fixture, input } from './api-fixture.mjs';

const repository = input.repository;

describe('POST /v1/stale-paths', () => {
  it('normalizes the files, defaults to the default branch, and returns the rows', async () => {
    const { request, store } = fixture();
    const row = { id: 'a', staleScopes: ['/x.ts'], allStale: true };
    store.stalePaths.mockResolvedValueOnce([row]);
    const response = await request('POST', '/v1/stale-paths', {
      repository: 'Vouchington/Vouchington',
      files: ['src/a.ts', '/b.ts'],
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ results: [row] });
    expect(store.stalePaths).toHaveBeenCalledWith({
      repository,
      files: ['/src/a.ts', '/b.ts'],
      branches: [null],
    });
  });

  it('passes the branches filter', async () => {
    const { request, store } = fixture();
    await request('POST', '/v1/stale-paths', { repository, files: ['a'], branches: '*' });
    expect(store.stalePaths).toHaveBeenCalledWith(expect.objectContaining({ branches: '*' }));
  });

  it('keeps any character git allows in a file name, such as *, ?, a backslash or a tab', async () => {
    const { request, store } = fixture();
    const files = ['src/*.ts', 'a/b?.ts', 'fixtures/a\\b.txt', 'fixtures/tab\there.txt'];
    expect((await request('POST', '/v1/stale-paths', { repository, files })).status).toBe(200);
    expect(store.stalePaths).toHaveBeenCalledWith(
      expect.objectContaining({ files: files.map((file) => `/${file}`) }),
    );
  });

  it.each([
    ['an empty list', { files: [] }],
    ['a missing list', {}],
    ['a folder', { files: ['src/'] }],
    ['a parent segment', { files: ['../a.ts'] }],
    ['an empty segment', { files: ['src//a.ts'] }],
    ['a NUL', { files: ['a\u0000b'] }],
    ['too many files', { files: Array.from({ length: 100_001 }, () => 'a') }],
    ['an unknown field', { files: ['a'], limit: 1 }],
    ['bad branches', { files: ['a'], branches: [] }],
  ])('rejects %s', async (_name, body) => {
    const { request, store } = fixture();
    const response = await request('POST', '/v1/stale-paths', { repository, ...body });
    expect(response.status).toBe(400);
    expect(store.stalePaths).not.toHaveBeenCalled();
  });

  it('accepts 100000 typical paths, a body far over the standard limit', async () => {
    const { request, store } = fixture();
    const files = Array.from(
      { length: 100_000 },
      (_, index) => `packages/service-${index % 50}/src/module-${index}/index.test.ts`,
    );
    expect(JSON.stringify({ repository, files }).length).toBeGreaterThan(5_000_000);
    const response = await request('POST', '/v1/stale-paths', { repository, files });
    expect(response.status).toBe(200);
    expect(store.stalePaths).toHaveBeenCalledOnce();
  });

  it('rejects a body over 16 MiB', async () => {
    const { request } = fixture();
    const response = await request('POST', '/v1/stale-paths', {
      repository,
      files: ['a'],
      padding: 'x'.repeat(17 * 1024 * 1024),
    });
    expect(response.status).toBe(413);
  });
});

describe('POST /v1/overview', () => {
  it('defaults the depth and branches and returns the counts', async () => {
    const { request, store } = fixture();
    const overview = {
      active: 2,
      archived: 1,
      byBranch: [{ branch: null, active: 2 }],
      folders: [{ folder: '/', count: 2 }],
    };
    store.overview.mockResolvedValueOnce(overview);
    const response = await request('POST', '/v1/overview', { repository });
    expect(await response.json()).toEqual(overview);
    expect(store.overview).toHaveBeenCalledWith({ repository, branches: [null], depth: 2 });
  });

  it.each([0, 11, 1.5, '2'])('rejects depth %s', async (depth) => {
    const { request, store } = fixture();
    expect((await request('POST', '/v1/overview', { repository, depth })).status).toBe(400);
    expect(store.overview).not.toHaveBeenCalled();
  });

  it('accepts depths 1 and 10 and keeps the standard body limit', async () => {
    const { request, store } = fixture();
    const statuses = await Promise.all(
      [1, 10].map(
        async (depth) => (await request('POST', '/v1/overview', { repository, depth })).status,
      ),
    );
    expect(statuses).toEqual([200, 200]);
    expect(store.overview).toHaveBeenCalledWith(expect.objectContaining({ depth: 10 }));
    const large = await request('POST', '/v1/overview', {
      repository,
      padding: 'x'.repeat(200_000),
    });
    expect(large.status).toBe(413);
  });
});
