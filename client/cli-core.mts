import { z } from 'zod';
import { operate } from './cli-api.mjs';
import { readFileList } from './file-list.mjs';
import type { FileListInput } from './file-list.mjs';
import { packageVersion } from './package-version.mjs';

const help = `Usage: agent-learnings <command> [id] [JSON]

Commands:
  add JSON              Create a learning
  get ID [JSON]         Get a learning
  search JSON           Search learnings
  prune JSON            Report learnings whose paths match none of the files listed on stdin
  overview JSON         Count learnings: active, archived, per branch, per folder
  history ID            Get a learning's history
  update ID JSON        Update a learning
  archive ID JSON       Archive a learning
  link ID JSON          Link two learnings
  mcp                   Run the MCP stdio server
  --help                Show this help
  --version             Show the installed version

JSON is the inner object of the API contract (docs/api.md), passed as one argument.
Set AGENT_LEARNINGS_URL and AGENT_LEARNINGS_TOKEN to configure the API endpoint and bearer token.

The CLI reads no git state: pass the repository (owner/name), paths, branches, and a pull request
or commit in a learning's source yourself. Paths are read from the repository root: src/a.ts is
/src/a.ts, a trailing / names a folder, and a saved scope may be a glob such as /**/*.test.ts.
A search's paths match those files and folders, anything under a requested folder, their parent
folders, a glob that matches them, and /.
search filters: paths, contains (verbatim, 3 or more characters) and textSearch (stemmed words)
narrow; semanticSearch only ranks (check the returned ranking). A search covers the default
branch unless it passes branches: [null, "<branch>"] adds a branch, "*" covers all, and each
result's branch says where it applies. Results carry a description, not the Markdown: get the
ones that apply. Pass nextCursor as cursor, with the same filters, for the next page; since
returns oldest first. A search with countUsage false, unusedSince, maxSearchHits, maxReads, or
order "leastUsed" counts no search hits. get counts a read unless it passes {"countUsage":false}.
A sweep, promotion, or cleanup passes countUsage false to both, so it marks nothing used.
add returns {learning, similar, similarity}. update takes the complete learning plus the
version you read and a note; on a version conflict get it again. archive takes {version, note,
relatedId?, source}; link takes {targetId, reason, source}. source holds harness, model,
sessionId, and optionally pr, commit, and evidence. A request holds at most 500 paths and 128 KiB;
prune takes up to 100000 files in 16 MiB. On HTTP 413 only a search may be split, into searches
over fewer paths. Never split add, update, or prune: a split update saves only some of its paths,
and a partial file list reports live learnings as stale. Send one smaller complete request, or
stop. From an unmerged branch, do not update or archive a default-branch learning. With
embeddings enabled, semanticSearch text is sent to the embedding provider (OpenAI or Gemini): put
no secret or personal data in any argument.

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
  if (args[0] === '--version' || args[0] === '-v') return packageVersion();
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
  // get takes an optional JSON object of read options.
  const hasBody = command === 'get' ? rest.length === 2 : command !== 'history';
  if (rest.length !== Number(hasId) + Number(hasBody))
    throw new Error(`Invalid arguments for ${command}; see --help`);
  const id = hasId ? rest[0] : undefined;
  const input: unknown = hasBody ? JSON.parse(rest[Number(hasId)]!) : undefined;
  return JSON.stringify(await operate(command, id, input, env));
}
