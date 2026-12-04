import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { runCli } from '../../client/cli-core.mjs';
import { changedPaths } from '../../client/cli-api.mjs';

const env = { AGENT_LEARNINGS_URL: 'http://example.test/', AGENT_LEARNINGS_TOKEN: 'secret' };

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('CLI arguments', () => {
  it('returns help and rejects invalid arguments before requesting', async () => {
    expect(await runCli(['--help'])).toContain('agent-learnings');
    await expect(runCli(['unknown'])).rejects.toThrow();
    await expect(runCli(['get'])).rejects.toThrow();
    await expect(runCli(['search', '{'])).rejects.toThrow();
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
      ['search', JSON.stringify({ repository: 'owner/repo', paths: ['existing'] }), '--changed'],
      {},
    );
    expect(result).toBe('{"matches":[]}');
    const payload = fetch.mock.calls[0]![1].body;
    if (typeof payload !== 'string') throw new Error('Missing JSON body');
    // Git paths are repository-relative; the contract reads them from the root.
    expect(JSON.parse(payload).paths).toEqual(['/existing', '/old name', '/new name']);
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
    await runCli(['search', '{"repository":"owner/repo"}', '--changed', '--base', 'base'], {});
    const payload = fetch.mock.calls[0]![1].body;
    if (typeof payload !== 'string') throw new Error('Missing JSON body');
    expect(JSON.parse(payload).paths).toEqual(['/before', '/after']);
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

it('shows default help and rejects extra arguments to MCP', async () => {
  expect(await runCli([])).toContain('--help');
  expect(await runCli(['-h'])).toContain('--help');
  await expect(runCli(['mcp', 'extra'])).rejects.toThrow();
});
