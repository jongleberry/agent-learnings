import { changedPaths, operate } from './cli-api.mjs';

const help = `Usage: agent-learnings <command> [id] [JSON] [--changed [--base REF]]

Commands:
  add JSON              Create a learning
  get ID                Get a learning
  search JSON           Search learnings
  --changed             Add paths from git diff HEAD
  --base REF            With --changed, compare merge base of REF and HEAD to HEAD
  history ID            Get a learning's history
  update ID JSON        Update a learning
  archive ID JSON       Archive a learning
  link ID JSON          Link two learnings
  mcp                   Run the MCP stdio server
  --help                Show this help

JSON is an object matching the API contract. Set AGENT_LEARNINGS_URL and
AGENT_LEARNINGS_TOKEN to configure the API endpoint and bearer token.
`;

export async function runCli(
  args: string[],
  env: NodeJS.ProcessEnv = process.env,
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
  if (!['add', 'get', 'search', 'history', 'update', 'archive', 'link'].includes(command))
    throw new Error(`Unknown command: ${command}`);
  const hasId = !['add', 'search'].includes(command);
  const hasBody = !['get', 'history'].includes(command);
  const changed = command === 'search' && rest.includes('--changed');
  const baseIndex = rest.indexOf('--base');
  let base: string | undefined;
  if (baseIndex !== -1) {
    base = rest[baseIndex + 1];
    if (!changed || !base || base.startsWith('-') || rest.lastIndexOf('--base') !== baseIndex)
      throw new Error('--base requires --changed and one ref');
  }
  const values = rest.filter(
    (value, index) =>
      !(changed && value === '--changed') &&
      index !== baseIndex &&
      (baseIndex === -1 || index !== baseIndex + 1),
  );
  if (values.length !== Number(hasId) + Number(hasBody))
    throw new Error(`Invalid arguments for ${command}; see --help`);
  const id = hasId ? values[0] : undefined;
  let input: unknown = hasBody ? JSON.parse(values[Number(hasId)]!) : undefined;
  if (changed) {
    if (!input || typeof input !== 'object' || Array.isArray(input))
      throw new Error('Search JSON must be an object');
    const search = input as { paths?: string[] };
    if (
      search.paths !== undefined &&
      (!Array.isArray(search.paths) || !search.paths.every((path) => typeof path === 'string'))
    )
      throw new Error('Search paths must be strings');
    input = {
      ...search,
      paths: [...new Set([...(search.paths ?? []), ...(await changedPaths(process.cwd(), base))])],
    };
  }
  return JSON.stringify(await operate(command, id, input, env));
}
