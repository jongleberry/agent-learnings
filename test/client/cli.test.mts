import { afterEach, expect, it, vi } from 'vitest';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';

const argv = process.argv;
const exitCode = process.exitCode;
afterEach(() => {
  process.argv = argv;
  process.exitCode = exitCode;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.resetModules();
});

it('writes help to stdout', async () => {
  process.argv = ['node', 'cli', '--help'];
  const out = vi.spyOn(process.stdout, 'write').mockReturnValue(true);
  await import('../../client/cli.mjs');
  await vi.waitFor(() =>
    expect(out).toHaveBeenCalledWith(expect.stringContaining('Usage: agent-learnings')),
  );
});

it('writes errors to stderr and sets a failure exit code', async () => {
  process.argv = ['node', 'cli', 'invalid'];
  const err = vi.spyOn(process.stderr, 'write').mockReturnValue(true);
  await import('../../client/cli.mjs');
  await vi.waitFor(() =>
    expect(err).toHaveBeenCalledWith(expect.stringContaining('Unknown command')),
  );
  expect(process.exitCode).toBe(1);
});

it('leaves stdout free for MCP messages', async () => {
  process.argv = ['node', 'cli', 'mcp'];
  const out = vi.spyOn(process.stdout, 'write').mockReturnValue(true);
  const connect = vi.spyOn(McpServer.prototype, 'connect').mockResolvedValue(undefined);
  await import('../../client/cli.mjs');
  await vi.waitFor(() => expect(connect).toHaveBeenCalled());
  expect(out).not.toHaveBeenCalled();
});

it('reports non-Error failures', async () => {
  process.argv = ['node', 'cli', 'get', 'id'];
  const err = vi.spyOn(process.stderr, 'write').mockReturnValue(true);
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => {
      throw 'connection lost';
    }),
  );
  await import('../../client/cli.mjs');
  await vi.waitFor(() => expect(err).toHaveBeenCalledWith('connection lost\n'));
  expect(process.exitCode).toBe(1);
});
