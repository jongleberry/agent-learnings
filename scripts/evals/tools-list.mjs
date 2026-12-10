// Writes plugins/claude-code/evals/mocks/agent-learnings/_tools.json: the tools/list answer of this
// checkout's MCP server, so the eval mocks show the model the real tool descriptions and schemas.
// Generated on every run from dist/ and never committed. Run `pnpm build` first.
// `--strip-descriptions` writes the baseline arm instead: the same names, argument shapes and
// types, with every tool and argument description emptied, so the gap between the arms is what the
// description text teaches.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const transport = new StdioClientTransport({
  command: process.execPath,
  args: [join(root, 'dist/client/cli.mjs'), 'mcp'],
  // A dead endpoint: listing tools makes no API call, and nothing here may reach a real service.
  env: {
    PATH: process.env.PATH ?? '',
    AGENT_LEARNINGS_URL: 'http://127.0.0.1:9',
    AGENT_LEARNINGS_TOKEN: 'unused',
  },
});
const client = new Client({ name: 'agent-learnings-evals', version: '0' });
await client.connect(transport);
const { tools } = await client.listTools();
await client.close();

// A schema property may itself be named `description` (an object); only string values are text.
const strip = (value) => {
  if (Array.isArray(value)) return value.map(strip);
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, inner]) =>
      key === 'description' && typeof inner === 'string' ? [key, ''] : [key, strip(inner)],
    ),
  );
};
const stripped = process.argv.includes('--strip-descriptions');

const out = join(root, 'plugins/claude-code/evals/mocks/agent-learnings');
mkdirSync(out, { recursive: true });
const file = join(out, '_tools.json');
writeFileSync(file, `${JSON.stringify({ tools: stripped ? strip(tools) : tools }, null, 2)}\n`);
console.log(`wrote ${tools.length} tools${stripped ? ' without descriptions' : ''} to ${file}`);
