// Runs the MCP contract evals on plugins/claude-code with pinned models: both arms, one after the
// other, as one comparison.
// Usage: node scripts/evals/run.mjs [--case <glob>] [--runs <n>] [runner flags]
//   with     the tools/list of this checkout, descriptions included (the arm under test)
//   without  the same tools with every description emptied (the baseline arm)
// It regenerates the mocked tools/list from dist/ before each arm, so run `pnpm build` before it.
// Results land in plugins/claude-code/evals/results/<timestamp>/ (git-ignored), and each arm's
// JSON summary in plugins/claude-code/evals/results/<arm>.json for scripts/evals/summarize.mjs,
// with <arm>.meta.json naming the inputs it measured and the comparison it belongs to.
// The HTML report stays local: pass --publish-report to also publish it privately to claude.ai.
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, linkSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fileDigest, fingerprint } from './fingerprint.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const flags = process.argv.slice(2);
if (flags[0] === 'with' || flags[0] === 'without') {
  console.error('run.mjs runs both arms in one call: drop the arm name');
  process.exit(1);
}
// These start the plugin's real MCP server as the operator, against their own service.
const unmocked = flags.filter((flag) =>
  /^--(?:mocks|allow-real-servers|allow-tools)(?:=|$)/.test(flag),
);
if (unmocked.length) {
  console.error(`refusing ${unmocked.join(' ')}: every eval tool call must reach a mock`);
  process.exit(1);
}
// Should a real server start anyway, it reaches nothing.
const { AGENT_LEARNINGS_TOKEN: _token, ...inherited } = process.env;
const env = { ...inherited, AGENT_LEARNINGS_URL: 'http://127.0.0.1:9' };

const results = join(root, 'plugins/claude-code/evals/results');
mkdirSync(results, { recursive: true });
// Both arms write the one mocked tools/list, so two runs in a checkout must not overlap. The lock
// holds its owner's pid, so a lock left by a run that was killed outright (SIGKILL) is taken over,
// not obeyed. Any other signal waits for the running arm to stop first (below).
const lock = join(results, '.run.lock');
const mine = `${process.pid}\n`;
const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === 'EPERM';
  }
};
const holder = () => {
  try {
    return readFileSync(lock, 'utf8');
  } catch {
    return null;
  }
};
const takeLock = () => {
  // Write the pid first and link it into place: the lock never exists without its owner's pid.
  const draft = `${lock}.${process.pid}`;
  writeFileSync(draft, mine);
  try {
    linkSync(draft, lock);
    return;
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
  } finally {
    rmSync(draft, { force: true });
  }
  const held = holder();
  if (held === null) return takeLock();
  const owner = Number(held.trim());
  if (!Number.isInteger(owner) || owner <= 0 || alive(owner)) {
    console.error(`${lock} is held by pid ${held.trim() || '?'}: another eval run is in progress`);
    process.exit(1);
  }
  // Remove it only if it still names that dead run, so a lock another run just took stays.
  if (holder() === held) rmSync(lock, { force: true });
  return takeLock();
};
takeLock();
process.on('exit', () => {
  if (holder() === mine) rmSync(lock, { force: true });
});

// Each child runs asynchronously, so a signal reaches this process while an arm runs. It is passed
// on to the running child, and this process exits only once that child has, so the lock is never
// released while a runner can still write results.
let running = null;
let stopping = false;
const run = (command, args) =>
  new Promise((resolve) => {
    const child = spawn(command, args, { cwd: root, stdio: 'inherit', env });
    running = child;
    child.on('error', (error) => {
      console.error(`${command}: ${error.message}`);
      resolve(1);
    });
    child.on('close', (code) => {
      running = null;
      resolve(code ?? 1);
    });
  });
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'])
  process.on(signal, () => {
    stopping = true;
    if (!running) process.exit(130);
    running.kill(signal);
    running.once('close', () => process.exit(130));
  });

const arms = ['with', 'without'];
const paths = (arm) => ({
  summary: join(results, `${arm}.json`),
  meta: join(results, `${arm}.meta.json`),
});
// Before any setup step: a run that fails at any point must not leave an older summary to be
// paired with a new arm.
for (const arm of arms) for (const path of Object.values(paths(arm))) rmSync(path, { force: true });

const pair = randomUUID();
const inputs = fingerprint(root);
// The cost ceiling covers the whole comparison: the second arm gets what the first one left.
let budget = Number(process.env.EVAL_MAX_COST_USD ?? '10');
let underTest = 0;
for (const arm of arms) {
  if (stopping) process.exit(130);
  if (!(budget > 0)) {
    console.error(`EVAL_MAX_COST_USD is spent before the ${arm} arm: raise it and rerun`);
    process.exit(1);
  }
  const { summary, meta } = paths(arm);
  // oxlint-disable-next-line no-await-in-loop -- the arms run one after the other, sharing _tools.json
  const tools = await run(process.execPath, [
    join(root, 'scripts/evals/tools-list.mjs'),
    ...(arm === 'without' ? ['--strip-descriptions'] : []),
  ]);
  if (tools !== 0) process.exit(tools);
  if (stopping) process.exit(130);
  // A case below its target fails the runner, but its summary is still a result to record.
  // oxlint-disable-next-line no-await-in-loop -- see above
  const status = await run('claude', [
    'plugin',
    'eval',
    join(root, 'plugins/claude-code'),
    '--json',
    summary,
    '--eval-dir',
    'evals',
    '--model',
    process.env.EVAL_AGENT_MODEL ?? 'claude-sonnet-5-5',
    '--judge-model',
    process.env.EVAL_JUDGE_MODEL ?? 'claude-haiku-5-5',
    // Without the plugin the agent has no tools at all, so the runner's own no-plugin arm would
    // score 0 by construction. The baseline is the `without` arm instead.
    '--ablation',
    'none',
    '--max-cost-usd',
    budget.toFixed(2),
    '--trust-plugin',
    // The baseline has no target, so its failing cases do not fail the command.
    ...(arm === 'without' ? ['--threshold', '0'] : []),
    // Keep every attempt's trace (tracePath in the JSON summary): a failure is read before any change.
    '--keep-temp',
    // The report holds case prompts and verdicts; publishing it is the operator's choice.
    ...(flags.includes('--publish-report') ? [] : ['--no-publish']),
    ...flags,
  ]);
  if (stopping) process.exit(130);
  if (!existsSync(summary)) process.exit(status);
  // The inputs must not change while the arms run, or the results describe neither version.
  if (fingerprint(root) !== inputs) {
    console.error('dist/ or the eval suite changed during the run: rerun');
    process.exit(1);
  }
  // `pair` ties the two arms to this one comparison, so the recorder never pairs an arm with a
  // baseline measured in another session.
  writeFileSync(
    meta,
    `${JSON.stringify({ fingerprint: inputs, pair, summary: fileDigest(summary) })}\n`,
  );
  const spent = JSON.parse(readFileSync(summary, 'utf8')).cases.reduce(
    (sum, entry) =>
      sum +
      entry.arms.with.reduce((total, attempt) => total + attempt.costUsd + attempt.judgeCostUsd, 0),
    0,
  );
  budget -= spent;
  if (arm === 'with') underTest = status;
}
process.exit(underTest);
