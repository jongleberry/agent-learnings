import { afterEach, describe, expect, it, vi } from 'vitest';
import { operate } from '../../client/cli-api.mjs';

const source = { harness: 'test', model: 'test', sessionId: 'session' };
const learning = {
  repository: 'owner/repo',
  paths: ['/src/a.ts'],
  title: 'title',
  description: 'summary',
  markdown: 'body',
  source,
  branch: null,
};
const env = { AGENT_LEARNINGS_URL: 'http://example.test/', AGENT_LEARNINGS_TOKEN: 'secret' };

afterEach(() => vi.unstubAllGlobals());

describe('CLI API', () => {
  it.each([
    ['add', undefined, learning, 'POST', '/v1/learnings'],
    [
      'search',
      undefined,
      {
        repository: 'owner/repo',
        textSearch: 'hello',
        branches: [null],
        archived: false,
        order: 'relevance',
        countUsage: true,
        limit: 10,
      },
      'POST',
      '/v1/search',
    ],
    [
      'stale-paths',
      undefined,
      { repository: 'owner/repo', files: ['/src/a.ts'], branches: [null] },
      'POST',
      '/v1/stale-paths',
    ],
    [
      'overview',
      undefined,
      { repository: 'owner/repo', branches: [null], depth: 2 },
      'POST',
      '/v1/overview',
    ],
    ['get', 'a/b', undefined, 'GET', '/v1/learnings/a%2Fb'],
    ['history', 'a', undefined, 'GET', '/v1/learnings/a/history'],
    ['update', 'a', { ...learning, version: 1, note: 'edit' }, 'PATCH', '/v1/learnings/a'],
    ['archive', 'a', { version: 1, note: 'done', source }, 'POST', '/v1/learnings/a/archive'],
    [
      'link',
      'a',
      { targetId: '11111111-1111-4111-8111-111111111111', reason: 'related', source },
      'POST',
      '/v1/learnings/a/links',
    ],
  ])('sends %s through the API', async (operation, id, body, method, path) => {
    const fetch = vi.fn(async (_url: string, _init: RequestInit) => new Response('{"ok":true}'));
    vi.stubGlobal('fetch', fetch);
    expect(await operate(operation, id, body, env)).toEqual({ ok: true });
    expect(fetch).toHaveBeenCalledWith(
      `http://example.test${path}`,
      expect.objectContaining({
        method,
        headers: expect.objectContaining({ authorization: 'Bearer secret' }),
        ...(body === undefined ? {} : { body: expect.any(String) }),
      }),
    );
    if (body !== undefined) {
      const payload = fetch.mock.calls[0]![1].body;
      if (typeof payload !== 'string') throw new Error('Missing JSON body');
      expect(JSON.parse(payload)).toEqual(body);
    }
  });

  it('rejects invalid operations without sending an HTTP request', async () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    await expect(operate('get', undefined, undefined)).rejects.toThrow();
    await expect(operate('invalid', 'a', undefined)).rejects.toThrow();
    expect(fetch).not.toHaveBeenCalled();
  });

  it('uses null for a successful empty response', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(null, { status: 204 })),
    );
    expect(await operate('get', 'a', undefined)).toBeNull();
  });
});
