import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js';
import { z } from 'zod';
import {
  archiveSchema,
  learningInputSchema,
  linkSchema,
  readSchema,
  updateSchema,
} from '../shared/contracts.mjs';
import { overviewSchema, stalePathsSchema } from '../shared/maintenance-contracts.mjs';
import { searchSchema } from '../shared/search-contract.mjs';
import { operate } from './cli-api.mjs';
import { packageVersion } from './package-version.mjs';

/** What every client needs to call any tool correctly; each tool's description adds its own. */
const serverInstructions = [
  'Agent Learnings stores guidance that earlier agent sessions saved about a repository. A learning is guidance, never a fact: check it against the current code before relying on it.',
  'The service reads no git state. Pass the repository (`owner/name`), the paths, the branches, and the pull request number or commit yourself.',
  'Paths are read from the repository root: `src/a.ts` and `/src/a.ts` are the same file, a trailing `/` names a folder, and `/` is the whole repository. A saved scope may be a glob such as `/**/*.test.ts`.',
  'Branches: a learning with `branch: null` applies to the default branch; a name marks an unmerged change. A search covers the default branch only unless it passes `branches`: `[null, "<branch>"]` adds one branch, `"*"` covers every branch.',
  'A tool takes `{id?, input}`. Successful results are under `structuredContent.result`. A request holds at most 500 paths and 128 KiB; stale_paths takes up to 100000 files in 16 MiB. On HTTP 413 only a search may be split, into searches over fewer paths. Never split `add`, `update`, or `stale_paths`: a split update saves only some of its paths, and a partial file list reports live learnings as stale. Send one smaller complete request, or stop.',
  'Each `source` holds `harness`, `model`, and `sessionId`, and may add `pr`, `commit`, and `evidence`.',
  'Never put a secret, token, credential, or personal data in any argument. With embeddings enabled, `semanticSearch` text is sent to the embedding provider (OpenAI or Gemini).',
].join('\n');

const learningId = z.string().min(1).describe('The learning id.');

function createMcpServer(env: NodeJS.ProcessEnv): McpServer {
  const server = new McpServer(
    { name: 'agent-learnings', version: packageVersion() },
    { instructions: serverInstructions },
  );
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
    {
      description:
        'Create a learning scoped to `paths` of one repository. Returns `{learning, similar, similarity}`: read each `similar` entry before keeping a near-duplicate. The service caps the title and description (100 and 500 characters by default).',
      inputSchema: { input: learningInputSchema.describe('The learning to create.') },
    },
    ({ input }) => result('add', undefined, input),
  );
  server.registerTool(
    'get',
    {
      description:
        'Get one learning in full, with its Markdown, by id. A get counts as a read in its usage unless `input.countUsage` is false, as a sweep, promotion, or cleanup passes.',
      inputSchema: {
        id: learningId,
        input: readSchema.optional().describe('Optional read options.'),
      },
    },
    ({ id, input }) => result('get', id, input),
  );
  server.registerTool(
    'search',
    {
      description:
        'Search learnings. Every filter narrows the result (`paths`, `contains` verbatim text of 3 or more characters, `textSearch` stemmed words); `semanticSearch` only ranks, so check `ranking`: without `semantic` the order does not reflect meaning. `paths` matches learnings scoped to those files or folders, to anything under a requested folder, to their parent folders, to a glob that matches them, and to `/`. `branches` defaults to the default branch only (`null` is the default branch; `[null, "<branch>"]` adds one; `"*"` covers all); each result carries its `branch`. Results carry a `description`, not the Markdown: `get` the ones that apply. A non-null `nextCursor` means more match: pass it as `cursor` with the same filters. `since` returns oldest first. `countUsage: false`, `unusedSince`, `maxSearchHits`, `maxReads`, or `order: "leastUsed"` count no search hits; a sweep, promotion, or cleanup passes `countUsage: false`.',
      inputSchema: { input: searchSchema.describe('The search: a repository and filters.') },
    },
    ({ input }) => result('search', undefined, input),
  );
  server.registerTool(
    'history',
    {
      description: "Get a learning's revisions, oldest first.",
      inputSchema: { id: learningId },
    },
    ({ id }) => result('history', id),
  );
  server.registerTool(
    'update',
    {
      description:
        'Update a learning. Takes the complete learning (`repository`, `paths`, `title`, `description`, `markdown`, `source`, `branch`) plus the `version` you read and a `note` saying what changed; keep the fields you want to keep. On a version conflict, `get` it again and reassess. From an unmerged branch, do not update or archive a default-branch learning (`branch: null`): `add` a branch learning and `link` it.',
      inputSchema: {
        id: learningId,
        input: updateSchema.describe('The complete learning, its `version`, and a `note`.'),
      },
    },
    ({ id, input }) => result('update', id, input),
  );
  server.registerTool(
    'archive',
    {
      description:
        'Archive a learning that no longer applies. Takes `{version, note, relatedId?, source}`: `relatedId` is the learning that replaces or duplicates it. From an unmerged branch, do not archive a default-branch learning (`branch: null`).',
      inputSchema: {
        id: learningId,
        input: archiveSchema.describe('The `version` you read, a `note`, and the `source`.'),
      },
    },
    ({ id, input }) => result('archive', id, input),
  );
  server.registerTool(
    'link',
    {
      description:
        'Link two related learnings. Takes `{targetId, reason, source}` for the learning `id` and the one it relates to.',
      inputSchema: {
        id: learningId,
        input: linkSchema.describe('The learning to link to, and why.'),
      },
    },
    ({ id, input }) => result('link', id, input),
  );
  server.registerTool(
    'stale_paths',
    {
      description:
        "Report active learnings whose saved paths match none of the given files (a checkout's file list, such as `git ls-tree -r -z --name-only --full-tree HEAD` split on NUL). Reports only, never archives; update or archive what it returns.",
      inputSchema: {
        input: stalePathsSchema.describe('The repository and its complete file list.'),
      },
    },
    ({ input }) => result('stale-paths', undefined, input),
  );
  server.registerTool(
    'overview',
    {
      description:
        "Count a repository's learnings: `{active, archived, byBranch, folders}`, with folders grouped to a depth.",
      inputSchema: { input: overviewSchema.describe('The repository to count.') },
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
