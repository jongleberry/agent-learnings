import { operate } from './cli-api.mjs';

const help = `Usage: agent-learnings <command> [id] [JSON]

Commands:
  add JSON              Create a learning
  get ID                Get a learning
  search JSON           Search learnings
  history ID            Get a learning's history
  update ID JSON        Update a learning
  archive ID JSON       Archive a learning
  link ID JSON          Link two learnings
  mcp                   Run the MCP stdio server
  --help                Show this help

JSON is an object matching the API contract. The CLI reads no git state: pass
repository paths in the JSON, a learning's branch, and a pull request or commit in its source. A
search covers the default branch unless it passes branches. Set AGENT_LEARNINGS_URL and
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
  if (rest.length !== Number(hasId) + Number(hasBody))
    throw new Error(`Invalid arguments for ${command}; see --help`);
  const id = hasId ? rest[0] : undefined;
  const input: unknown = hasBody ? JSON.parse(rest[Number(hasId)]!) : undefined;
  return JSON.stringify(await operate(command, id, input, env));
}
