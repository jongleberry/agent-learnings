import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js';
import { z } from 'zod';
import {
  archiveSchema,
  learningInputSchema,
  linkSchema,
  updateSchema,
} from '../shared/contracts.mjs';
import { overviewSchema, stalePathsSchema } from '../shared/maintenance-contracts.mjs';
import { searchSchema } from '../shared/search-contract.mjs';
import { operate } from './cli-api.mjs';

function createMcpServer(env: NodeJS.ProcessEnv): McpServer {
  const server = new McpServer({ name: 'agent-learnings', version: '1.0.0' });
  const result = async (operation: string, id?: string, input?: unknown) => {
    try {
      const value = await operate(operation, id, input, env);
      return {
        content: [{ type: 'text' as const, text: JSON.stringify(value) }],
        structuredContent: { result: value },
      };
    } catch (error) {
      return {
        content: [
          { type: 'text' as const, text: error instanceof Error ? error.message : String(error) },
        ],
        isError: true,
      };
    }
  };
  server.registerTool(
    'add',
    { description: 'Create a learning', inputSchema: { input: learningInputSchema } },
    ({ input }) => result('add', undefined, input),
  );
  server.registerTool(
    'get',
    { description: 'Get a learning', inputSchema: { id: z.string().min(1) } },
    ({ id }) => result('get', id),
  );
  server.registerTool(
    'search',
    {
      description:
        'Search learnings. Every filter narrows the result; semanticSearch only ranks. Results carry a description instead of the Markdown: get the ones that apply.',
      inputSchema: { input: searchSchema },
    },
    ({ input }) => result('search', undefined, input),
  );
  server.registerTool(
    'history',
    { description: 'Get learning history', inputSchema: { id: z.string().min(1) } },
    ({ id }) => result('history', id),
  );
  server.registerTool(
    'update',
    {
      description: 'Update a learning',
      inputSchema: { id: z.string().min(1), input: updateSchema },
    },
    ({ id, input }) => result('update', id, input),
  );
  server.registerTool(
    'archive',
    {
      description: 'Archive a learning',
      inputSchema: { id: z.string().min(1), input: archiveSchema },
    },
    ({ id, input }) => result('archive', id, input),
  );
  server.registerTool(
    'link',
    { description: 'Link learnings', inputSchema: { id: z.string().min(1), input: linkSchema } },
    ({ id, input }) => result('link', id, input),
  );
  server.registerTool(
    'stale_paths',
    {
      description:
        "Report active learnings whose saved paths match none of the given files (a checkout's file list, such as `git -c core.quotePath=false ls-tree -r --name-only --full-tree HEAD`). Reports only; update or archive what it returns.",
      inputSchema: { input: stalePathsSchema },
    },
    ({ input }) => result('stale-paths', undefined, input),
  );
  server.registerTool(
    'overview',
    {
      description:
        "Count a repository's learnings: active, archived, per branch, and per folder to a depth.",
      inputSchema: { input: overviewSchema },
    },
    ({ input }) => result('overview', undefined, input),
  );
  return server;
}

export async function startMcp(
  env: NodeJS.ProcessEnv = process.env,
  transport: Transport = new StdioServerTransport(),
): Promise<McpServer> {
  const server = createMcpServer(env);
  await server.connect(transport);
  return server;
}
