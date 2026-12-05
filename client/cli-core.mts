import { z } from 'zod';
import { operate } from './cli-api.mjs';
import { readFileList } from './file-list.mjs';
import type { FileListInput } from './file-list.mjs';

const help = `Usage: agent-learnings <command> [id] [JSON]

Commands:
  add JSON              Create a learning
  get ID                Get a learning
  search JSON           Search learnings
  prune JSON            Report learnings whose paths match none of the files listed on stdin
  overview JSON         Count learnings: active, archived, per branch, per folder
  history ID            Get a learning's history
  update ID JSON        Update a learning
  archive ID JSON       Archive a learning
  link ID JSON          Link two learnings
  mcp                   Run the MCP stdio server
  --help                Show this help

JSON is an object matching the API contract. The CLI reads no git state: pass
repository paths in the JSON, a learning's branch, and a pull request or commit in its source. A
search covers the default branch unless it passes branches. A search with unusedSince,
maxSearchHits, maxReads, or order "leastUsed" reviews usage and counts no search hits. Set AGENT_LEARNINGS_URL and
AGENT_LEARNINGS_TOKEN to configure the API endpoint and bearer token.

prune only reports: it reads the repository's file list from stdin, one path per line, and
prints the learnings with a saved path that matches none of them. Update or archive what it
reports with the other commands. The list is at most 100000 files.
  git ls-tree -r -z --name-only --full-tree HEAD | agent-learnings prune '{"repository":"owner/name"}'
`;

export async function runCli(
  args: string[],
  env: NodeJS.ProcessEnv = process.env,
  stdin: FileListInput = process.stdin,
): Promise<string | undefined> {
  if (args.length === 0 || args[0] === '--help' || args[0] === '-h') return help;
  const command = args[0]!;
  const rest = args.slice(1);
  if (command === 'mcp') {
    if (rest.length) throw new Error('mcp takes no arguments');
    const { startMcp } = await import('./mcp.mjs');
    await startMcp(env);
    return undefined;
  }
  if (command === 'prune') {
    if (rest.length !== 1) throw new Error('Invalid arguments for prune; see --help');
    const input = {
      ...z.record(z.string(), z.unknown()).parse(JSON.parse(rest[0]!)),
      files: await readFileList(stdin),
    };
    return JSON.stringify(await operate('stale-paths', undefined, input, env));
  }
  if (
    !['add', 'get', 'search', 'overview', 'history', 'update', 'archive', 'link'].includes(command)
  )
    throw new Error(`Unknown command: ${command}`);
  const hasId = !['add', 'search', 'overview'].includes(command);
  const hasBody = !['get', 'history'].includes(command);
  if (rest.length !== Number(hasId) + Number(hasBody))
    throw new Error(`Invalid arguments for ${command}; see --help`);
  const id = hasId ? rest[0] : undefined;
  const input: unknown = hasBody ? JSON.parse(rest[Number(hasId)]!) : undefined;
  return JSON.stringify(await operate(command, id, input, env));
}
