import { afterEach, expect, it, vi } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { z } from 'zod';
import { startMcp } from '../../client/mcp.mjs';

afterEach(() => vi.unstubAllGlobals());

const fieldSchema = z.looseObject({ description: z.string().optional() });
const toolSchema = z.looseObject({
  properties: z.record(
    z.string(),
    fieldSchema.extend({ properties: z.record(z.string(), fieldSchema).optional() }),
  ),
});

/** Every schema field without a description, top level and one level inside an object such as `input`. */
function undescribedFields(tool: string, inputSchema: unknown): string[] {
  const { properties } = toolSchema.parse(inputSchema);
  return Object.entries(properties).flatMap(([name, field]) => [
    ...(field.description ? [] : [`${tool}.${name}`]),
    ...Object.entries(field.properties ?? {})
      .filter(([, inner]) => !inner.description)
      .map(([inner]) => `${tool}.${name}.${inner}`),
  ]);
}

it('exposes tools and returns structured API results and errors over MCP', async () => {
  const fetch = vi.fn(async () => new Response('{"id":"a"}'));
  vi.stubGlobal('fetch', fetch);
  const client = new Client({ name: 'test', version: '1' });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const [server] = await Promise.all([
    startMcp({ AGENT_LEARNINGS_URL: 'http://example.test' }, serverTransport),
    client.connect(clientTransport),
  ]);
  try {
    const tools = await client.listTools();
    expect(tools.tools.map((tool) => tool.name).toSorted()).toEqual([
      'add',
      'archive',
      'get',
      'history',
      'link',
      'overview',
      'search',
      'stale_paths',
      'update',
    ]);
    expect(client.getInstructions()?.length).toBeGreaterThan(0);
    expect(client.getServerVersion()?.version).toMatch(/^\d+\.\d+\.\d+/);
    for (const tool of tools.tools) expect(tool.description?.length).toBeGreaterThan(30);
    expect(tools.tools.flatMap((tool) => undescribedFields(tool.name, tool.inputSchema))).toEqual(
      [],
    );
    const search = tools.tools.find((tool) => tool.name === 'search');
    expect(search?.description).toContain('nextCursor');
    expect(await client.callTool({ name: 'get', arguments: { id: 'a' } })).toMatchObject({
      structuredContent: { result: { id: 'a' } },
    });
    expect(fetch).toHaveBeenCalledWith(
      'http://example.test/v1/learnings/a',
      expect.objectContaining({ method: 'GET' }),
    );
    await client.callTool({ name: 'get', arguments: { id: 'a', input: { countUsage: false } } });
    expect(fetch).toHaveBeenLastCalledWith(
      'http://example.test/v1/learnings/a?countUsage=false',
      expect.objectContaining({ method: 'GET' }),
    );
    const source = { harness: 'test', model: 'test', sessionId: 'session' };
    const input = {
      repository: 'owner/repo',
      paths: ['a'],
      title: 'title',
      description: 'summary',
      markdown: 'body',
      source,
    };
    await Promise.all(
      (
        [
          ['add', { input }],
          ['search', { input: { repository: 'owner/repo', textSearch: 'word' } }],
          ['stale_paths', { input: { repository: 'owner/repo', files: ['src/a.ts'] } }],
          ['overview', { input: { repository: 'owner/repo', depth: 3 } }],
          ['update', { id: 'a', input: { ...input, version: 1, note: 'edit' } }],
          ['archive', { id: 'a', input: { version: 1, note: 'done', source } }],
          [
            'link',
            {
              id: 'a',
              input: {
                targetId: '11111111-1111-4111-8111-111111111111',
                reason: 'related',
                source,
              },
            },
          ],
        ] as const
      ).map(async ([name, args]) => {
        expect(await client.callTool({ name, arguments: args })).toMatchObject({
          structuredContent: { result: { id: 'a' } },
        });
      }),
    );
    fetch.mockResolvedValueOnce(new Response('failed', { status: 500 }));
    expect(await client.callTool({ name: 'history', arguments: { id: 'a' } })).toMatchObject({
      isError: true,
    });
  } finally {
    await client.close();
    await server.close();
  }
});

it('starts the stdio transport from the CLI', async () => {
  const { McpServer } = await import('@modelcontextprotocol/sdk/server/mcp.js');
  const { StdioServerTransport } = await import('@modelcontextprotocol/sdk/server/stdio.js');
  const connect = vi.spyOn(McpServer.prototype, 'connect').mockResolvedValue(undefined);
  try {
    const { runCli } = await import('../../client/cli-core.mjs');
    expect(await runCli(['mcp'], {})).toBeUndefined();
    expect(connect).toHaveBeenCalledWith(expect.any(StdioServerTransport));
  } finally {
    connect.mockRestore();
  }
});

it('returns a non-Error failure as an MCP error', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => {
      throw 'network failed';
    }),
  );
  const client = new Client({ name: 'test', version: '1' });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const [server] = await Promise.all([
    startMcp({}, serverTransport),
    client.connect(clientTransport),
  ]);
  try {
    expect(await client.callTool({ name: 'get', arguments: { id: 'a' } })).toMatchObject({
      isError: true,
      content: [{ text: 'network failed' }],
    });
  } finally {
    await client.close();
    await server.close();
  }
});
