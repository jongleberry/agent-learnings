// Runs the MCP contract evals on plugins/claude-code with pinned models, one arm per call.
// Usage: node scripts/evals/run.mjs <with|without> [--case <glob>] [--runs <n>] [runner flags]
//   with     the tools/list of this checkout, descriptions included (the arm under test)
//   without  the same tools with every description emptied (the baseline arm)
// It regenerates the mocked tools/list from dist/ first, so run `pnpm build` before it. Results
// land in plugins/claude-code/evals/results/<timestamp>/ (git-ignored), and the runner's JSON
// summary in plugins/claude-code/evals/results/<arm>.json for scripts/evals/summarize.mjs.
import { spawnSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const [arm, ...rest] = process.argv.slice(2);
if (arm !== 'with' && arm !== 'without') {
  console.error('usage: node scripts/evals/run.mjs <with|without> [runner flags]');
  process.exit(1);
}
const step = (command, args) => {
  const { status } = spawnSync(command, args, { cwd: root, stdio: 'inherit' });
  if (status !== 0) process.exit(status ?? 1);
};

step(process.execPath, [
  join(root, 'scripts/evals/tools-list.mjs'),
  ...(arm === 'without' ? ['--strip-descriptions'] : []),
]);
const results = join(root, 'plugins/claude-code/evals/results');
mkdirSync(results, { recursive: true });
step('claude', [
  'plugin',
  'eval',
  join(root, 'plugins/claude-code'),
  '--json',
  join(results, `${arm}.json`),
  '--eval-dir',
  'evals',
  '--model',
  process.env.EVAL_AGENT_MODEL ?? 'claude-sonnet-5-5',
  '--judge-model',
  process.env.EVAL_JUDGE_MODEL ?? 'claude-haiku-5-5',
  // Without the plugin the agent has no tools at all, so the runner's own no-plugin arm would
  // score 0 by construction. The baseline is the `without` arm above instead.
  '--ablation',
  'none',
  '--max-cost-usd',
  process.env.EVAL_MAX_COST_USD ?? '10',
  '--trust-plugin',
  // The baseline has no target, so its failing cases do not fail the command.
  ...(arm === 'without' ? ['--threshold', '0'] : []),
  // Keep every attempt's trace (tracePath in the JSON summary): a failure is read before any change.
  '--keep-temp',
  ...rest,
]);
