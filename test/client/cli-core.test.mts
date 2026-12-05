import { afterEach, describe, expect, it, vi } from 'vitest';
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
});

it('shows default help and rejects extra arguments to MCP', async () => {
  expect(await runCli([])).toContain('--help');
  expect(await runCli(['-h'])).toContain('--help');
  await expect(runCli(['mcp', 'extra'])).rejects.toThrow();
});
