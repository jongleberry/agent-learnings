import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { runCli } from '../src/cli-core.js';
import { changedPaths, operate } from '../src/cli-api.js';

const source = { harness: 'test', model: 'test', sessionId: 'session' };
const learning = {
  repository: 'owner/repo',
  paths: ['src/a.ts'],
  title: 'title',
  markdown: 'body',
  source,
};
const env = { AGENT_LEARNINGS_URL: 'http://example.test/', AGENT_LEARNINGS_TOKEN: 'secret' };

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('CLI API', () => {
  it.each([
    ['add', undefined, learning, 'POST', '/v1/learnings'],
    [
      'search',
      undefined,
      { repository: 'owner/repo', mode: 'text', query: 'hello', limit: 10 },
      'POST',
      '/v1/search',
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

  it('returns help and rejects invalid arguments before requesting', async () => {
    expect(await runCli(['--help'])).toContain('agent-learnings');
    await expect(runCli(['unknown'])).rejects.toThrow();
    await expect(runCli(['get'])).rejects.toThrow();
    await expect(runCli(['search', '{'])).rejects.toThrow();
    await expect(operate('get', undefined, undefined)).rejects.toThrow();
    await expect(operate('invalid', 'a', undefined)).rejects.toThrow();
  });

  it('prints JSON and reports unsuccessful API responses', async () => {
    const fetch = vi.fn(async () => new Response('{"id":"a"}'));
    vi.stubGlobal('fetch', fetch);
    expect(await runCli(['get', 'a'], {})).toBe('{"id":"a"}');
    expect(fetch).toHaveBeenCalledWith(
      'http://127.0.0.1:8787/v1/learnings/a',
      expect.objectContaining({ method: 'GET' }),
    );
    fetch.mockResolvedValueOnce(new Response('denied', { status: 403 }));
    await expect(runCli(['get', 'a'], env)).rejects.toThrow('403');
  });
});

it('includes both sides of a git rename', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'agent-learnings-'));
  try {
    execFileSync('git', ['init', '-q', dir]);
    execFileSync('git', ['-C', dir, 'config', 'user.name', 'Test']);
    execFileSync('git', ['-C', dir, 'config', 'user.email', 'test@example.invalid']);
    writeFileSync(join(dir, 'old name'), 'content');
    execFileSync('git', ['-C', dir, 'add', 'old name']);
    execFileSync('git', ['-C', dir, 'commit', '-qm', 'fixture']);
    execFileSync('git', ['-C', dir, 'mv', 'old name', 'new name']);
    expect(await changedPaths(dir)).toEqual(['old name', 'new name']);
    vi.spyOn(process, 'cwd').mockReturnValue(dir);
    const fetch = vi.fn(async (_url: string, _init: RequestInit) => new Response('{"matches":[]}'));
    vi.stubGlobal('fetch', fetch);
    const result = await runCli(
      [
        'search',
        JSON.stringify({ repository: 'owner/repo', mode: 'path', paths: ['existing'] }),
        '--changed',
      ],
      {},
    );
    expect(result).toBe('{"matches":[]}');
    const payload = fetch.mock.calls[0]![1].body;
    if (typeof payload !== 'string') throw new Error('Missing JSON body');
    expect(JSON.parse(payload).paths).toEqual(['existing', 'old name', 'new name']);
    await expect(runCli(['search', 'null', '--changed'])).rejects.toThrow();
    await expect(runCli(['search', '{"paths":42}', '--changed'])).rejects.toThrow();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

it('compares committed changes to a base ref and rejects unsafe refs', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'agent-learnings-'));
  try {
    execFileSync('git', ['init', '-q', dir]);
    execFileSync('git', ['-C', dir, 'config', 'user.name', 'Test']);
    execFileSync('git', ['-C', dir, 'config', 'user.email', 'test@example.invalid']);
    writeFileSync(join(dir, 'before'), 'content');
    execFileSync('git', ['-C', dir, 'add', 'before']);
    execFileSync('git', ['-C', dir, 'commit', '-qm', 'base']);
    execFileSync('git', ['-C', dir, 'branch', 'base']);
    execFileSync('git', ['-C', dir, 'mv', 'before', 'after']);
    execFileSync('git', ['-C', dir, 'commit', '-qm', 'rename']);
    expect(await changedPaths(dir, 'base')).toEqual(['before', 'after']);
    vi.spyOn(process, 'cwd').mockReturnValue(dir);
    const fetch = vi.fn(async (_url: string, _init: RequestInit) => new Response('{}'));
    vi.stubGlobal('fetch', fetch);
    await runCli(
      ['search', '{"repository":"owner/repo","mode":"path"}', '--changed', '--base', 'base'],
      {},
    );
    const payload = fetch.mock.calls[0]![1].body;
    if (typeof payload !== 'string') throw new Error('Missing JSON body');
    expect(JSON.parse(payload).paths).toEqual(['before', 'after']);
    writeFileSync(join(dir, 'another'), 'new');
    execFileSync('git', ['-C', dir, 'add', 'another']);
    expect(await changedPaths(dir)).toEqual(['another']);
    await expect(runCli(['search', '{}', '--base', 'base'])).rejects.toThrow();
    await expect(runCli(['search', '{}', '--changed', '--base'])).rejects.toThrow();
    await expect(runCli(['search', '{}', '--changed', '--base', '--help'])).rejects.toThrow();
    await expect(
      runCli(['search', '{}', '--changed', '--base', 'base', '--base', 'base']),
    ).rejects.toThrow();
    await expect(changedPaths(dir, '--help')).rejects.toThrow();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

it('handles empty API responses and default help', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(null, { status: 204 })),
  );
  expect(await operate('get', 'a', undefined)).toBeNull();
  expect(await runCli([])).toContain('--help');
  expect(await runCli(['-h'])).toContain('--help');
  await expect(runCli(['mcp', 'extra'])).rejects.toThrow();
});
