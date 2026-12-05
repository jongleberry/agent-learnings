import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { readFileSync } from 'node:fs';
import { runCli } from '../../client/cli-core.mjs';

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
    // The CLI has no git access: paths come from the agent, not from a diff.
    await expect(runCli(['search', '{}', '--changed'])).rejects.toThrow();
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

  it('sends the JSON argument as the request body, after the id when a command takes one', async () => {
    const fetch = vi.fn(async (_url: string, _init: RequestInit) => new Response('{}'));
    vi.stubGlobal('fetch', fetch);
    const body = (call: number) => JSON.parse(z.string().parse(fetch.mock.calls[call]![1].body));
    await runCli(['search', '{"repository":"Owner/Repo","paths":["a.ts"]}'], env);
    expect(fetch.mock.calls[0]![0]).toBe('http://example.test/v1/search');
    expect(body(0)).toMatchObject({ repository: 'owner/repo', paths: ['/a.ts'] });
    const id = '018f164f-2e8e-7fff-b000-000000000001';
    const source = { harness: 'codex', model: 'sol', sessionId: 's' };
    await runCli(['archive', id, JSON.stringify({ version: 1, note: 'Gone', source })], env);
    expect(fetch.mock.calls[1]![0]).toBe(`http://example.test/v1/learnings/${id}/archive`);
    expect(body(1)).toEqual({ version: 1, note: 'Gone', source });
  });

  it('gets without counting a read only when asked', async () => {
    const fetch = vi.fn(async (_url: string, _init: RequestInit) => new Response('{}'));
    vi.stubGlobal('fetch', fetch);
    await runCli(['get', 'a'], env);
    await runCli(['get', 'a', '{"countUsage":false}'], env);
    await runCli(['get', 'a', '{"countUsage":true}'], env);
    expect(fetch.mock.calls.map(([url]) => url)).toEqual([
      'http://example.test/v1/learnings/a',
      'http://example.test/v1/learnings/a?countUsage=false',
      'http://example.test/v1/learnings/a',
    ]);
    await expect(runCli(['get', 'a', '{"count":false}'], env)).rejects.toThrow();
    await expect(runCli(['get', 'a', '{}', 'extra'], env)).rejects.toThrow();
    await expect(runCli(['history', 'a', '{}'], env)).rejects.toThrow();
  });
});

it('prints the version in package.json for --version and -v', async () => {
  const { version } = z
    .object({ version: z.string() })
    .parse(JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')));
  expect(await runCli(['--version'])).toBe(version);
  expect(await runCli(['-v'])).toBe(version);
});

it('shows default help and rejects extra arguments to MCP', async () => {
  expect(await runCli([])).toContain('--help');
  expect(await runCli(['-h'])).toContain('--help');
  await expect(runCli(['mcp', 'extra'])).rejects.toThrow();
});
