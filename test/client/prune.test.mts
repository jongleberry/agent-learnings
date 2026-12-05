import { Readable } from 'node:stream';
import { z } from 'zod';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { runCli } from '../../client/cli-core.mjs';

const env = { AGENT_LEARNINGS_URL: 'http://example.test/', AGENT_LEARNINGS_TOKEN: 'secret' };
const reply = '{"results":[]}';
const prune = ['prune', '{"repository":"o/r"}'];

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('prune', () => {
  it('sends the file list from stdin with the JSON and ignores blank lines', async () => {
    const fetch = vi.fn(async (_url: string, _init: RequestInit) => new Response(reply));
    vi.stubGlobal('fetch', fetch);
    const stdin = Readable.from(['src/a.ts\n\n  \nsrc/b', '.ts\r\n']);
    expect(await runCli(['prune', '{"repository":"Owner/Repo"}'], env, stdin)).toBe(reply);
    const [url, init] = fetch.mock.calls[0]!;
    expect(url).toBe('http://example.test/v1/stale-paths');
    expect(JSON.parse(z.string().parse(init.body))).toEqual({
      repository: 'owner/repo',
      files: ['/src/a.ts', '/src/b.ts'],
      branches: [null],
    });
  });

  it('reads NUL-separated paths from git -z, which never quotes a name', async () => {
    const fetch = vi.fn(async (_url: string, _init: RequestInit) => new Response(reply));
    vi.stubGlobal('fetch', fetch);
    const stdin = Readable.from(['src/a.ts\0docs/caf\u00e9.md\0with space.ts\0']);
    expect(await runCli(['prune', '{"repository":"owner/repo"}'], env, stdin)).toBe(reply);
    const [, init] = fetch.mock.calls[0]!;
    expect(JSON.parse(z.string().parse(init.body)).files).toEqual([
      '/src/a.ts',
      '/docs/caf\u00e9.md',
      '/with space.ts',
    ]);
    // A name made only of spaces is a real file in a NUL-separated list.
    fetch.mockClear();
    const spaces = Readable.from(['a\0   \0']);
    await runCli(['prune', '{"repository":"owner/repo"}'], env, spaces);
    const [, spacesInit] = fetch.mock.calls[0]!;
    expect(JSON.parse(z.string().parse(spacesInit.body)).files).toEqual(['/a', '/   ']);
  });

  it('reads byte chunks', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(reply)),
    );
    expect(await runCli(prune, env, Readable.from([Buffer.from('src/a.ts\n')]))).toBe(reply);
  });

  it('fails clearly without a piped list and sends nothing', async () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    const terminal = Object.assign(Readable.from([]), { isTTY: true });
    await expect(runCli(prune, env, terminal)).rejects.toThrow('ls-tree');
    await expect(runCli(prune, env, Readable.from(['\n']))).rejects.toThrow('no file paths');
    await expect(runCli(['prune'], env, Readable.from(['a']))).rejects.toThrow('Invalid arguments');
    await expect(runCli([...prune, 'extra'], env, Readable.from(['a']))).rejects.toThrow(
      'Invalid arguments',
    );
    // A folder is not a file.
    await expect(runCli(prune, env, Readable.from(['src/\n']))).rejects.toThrow();
    expect(fetch).not.toHaveBeenCalled();
  });

  it('shows the prune example in help', async () => {
    expect(await runCli(['--help'])).toContain(
      `git ls-tree -r -z --name-only --full-tree HEAD | agent-learnings prune '{"repository":"owner/name"}'`,
    );
  });
});

describe('overview', () => {
  it('sends the default depth and branches', async () => {
    const fetch = vi.fn(async (_url: string, _init: RequestInit) => new Response('{"active":0}'));
    vi.stubGlobal('fetch', fetch);
    expect(await runCli(['overview', '{"repository":"o/r"}'], env)).toBe('{"active":0}');
    expect(JSON.parse(z.string().parse(fetch.mock.calls[0]![1].body))).toEqual({
      repository: 'o/r',
      branches: [null],
      depth: 2,
    });
    await expect(runCli(['overview', '{"repository":"o/r","depth":11}'], env)).rejects.toThrow();
    await expect(runCli(['overview'], env)).rejects.toThrow('Invalid arguments');
  });
});
