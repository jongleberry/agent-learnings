// Writes a run's results into plugins/claude-code/evals/cases.csv and regenerates the generated
// blocks in plugins/claude-code/evals/README.md from that CSV.
// Usage:
//   node scripts/evals/summarize.mjs --commit <sha>   record results/with.json and results/without.json
//   node scripts/evals/summarize.mjs --check          fail when the CSV and the cases or README differ
// Both arms must come from one scripts/evals/run.mjs call on the same inputs, run the same cases,
// and run every planned attempt.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseCsv, toCsv, wilson } from './cases-csv.mjs';
import { fileDigest } from './fingerprint.mjs';
import { neededPasses, readme } from './readme.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const suite = join(root, 'plugins/claude-code/evals');
const csvPath = join(suite, 'cases.csv');
const readmePath = join(suite, 'README.md');

const pct = (value) => String(Math.round(value));
const fail = (message) => {
  console.error(message);
  process.exit(1);
};

const caseNames = () =>
  readdirSync(suite, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && existsSync(join(suite, entry.name, 'prompt.md')))
    .map((entry) => entry.name)
    .toSorted();
// A YAML comment (` #` to the end of the line) is not part of the tag.
const unquote = (tag) =>
  tag
    .replace(/\s+#.*$/, '')
    .trim()
    .replace(/^(["'])(.*)\1$/, '$2');

/** The frontmatter `tags` of a case, written as a flow list (`[a, b]`) or a block list (`- a`). */
const promptTags = (name) => {
  const text = readFileSync(join(suite, name, 'prompt.md'), 'utf8');
  const frontmatter = text.match(/^---\n([\s\S]*?)\n---/)?.[1] ?? '';
  const flow = frontmatter.match(/^tags:\s*\[([^\]]*)\]\s*(?:#.*)?$/m);
  if (flow) return flow[1].split(',').map(unquote).filter(Boolean);
  const block = frontmatter.match(/^tags:\s*\n((?:[ \t]*-[^\n]*(?:\n|$))+)/m);
  return (block?.[1] ?? '')
    .split('\n')
    .map((line) => unquote(line.replace(/^[ \t]*-/, '')))
    .filter(Boolean);
};

const rows = parseCsv(readFileSync(csvPath, 'utf8'));
const problems = [];
const names = caseNames();
// One row per case: a second row would count the case's attempts and cost twice.
const seen = new Set();
for (const row of rows) {
  if (seen.has(row.case)) problems.push(`${row.case}: more than one row in cases.csv`);
  seen.add(row.case);
}
for (const name of names) {
  const row = rows.find((candidate) => candidate.case === name);
  if (!row) {
    problems.push(`${name}: no row in cases.csv`);
    continue;
  }
  // The runner selects cases by these tags, so they must be the CSV's group and priority exactly.
  const expected = [...row.group.split(' '), `priority-${row.priority}`].toSorted().join(' ');
  const tags = promptTags(name).toSorted().join(' ');
  if (tags !== expected)
    problems.push(`${name}: prompt.md tags [${tags}] differ from cases.csv [${expected}]`);
}
for (const row of rows)
  if (!names.includes(row.case)) problems.push(`${row.case}: in cases.csv but has no case folder`);

if (process.argv.includes('--check')) {
  if (readFileSync(readmePath, 'utf8') !== readme(root, readmePath, rows))
    problems.push('README.md differs from cases.csv: run scripts/evals/summarize.mjs');
  for (const problem of problems) console.error(problem);
  process.exit(problems.length ? 1 : 0);
}
if (problems.length) fail(problems.join('\n'));

const commit = process.argv[process.argv.indexOf('--commit') + 1];
if (!process.argv.includes('--commit') || !commit)
  fail('usage: node scripts/evals/summarize.mjs --commit <sha> | --check');

const load = (arm) => {
  const summary = join(suite, 'results', `${arm}.json`);
  const meta = join(suite, 'results', `${arm}.meta.json`);
  if (!existsSync(summary) || !existsSync(meta))
    fail(`results/${arm}.json or its .meta.json is missing: run scripts/evals/run.mjs`);
  const { fingerprint, pair, summary: digest } = JSON.parse(readFileSync(meta, 'utf8'));
  if (fileDigest(summary) !== digest)
    fail(`results/${arm}.json is not the summary its .meta.json describes: rerun that arm`);
  return { run: JSON.parse(readFileSync(summary, 'utf8')), fingerprint, pair };
};
const withArm = load('with');
const withoutArm = load('without');
// The gap is only the descriptions' effect when everything else about the two arms is the same,
// including the session: scores drift between runs, so a baseline from another one is no control.
if (!withArm.pair || withArm.pair !== withoutArm.pair)
  fail('the arms come from different scripts/evals/run.mjs calls: rerun both in one call');
if (withArm.fingerprint !== withoutArm.fingerprint)
  fail('the arms ran on different builds or suite files: rerun both arms');
for (const { run } of [withArm, withoutArm])
  if (run.partial) fail(`run ${run.startedAt} is partial: rerun it before recording`);
const setup = ({ run }) =>
  `agent ${run.suite.modelOverride}, judge ${run.suite.judgeModel}, claude ${run.claudeVersion}`;
if (setup(withArm) !== setup(withoutArm))
  fail(`the arms differ: with ${setup(withArm)}; without ${setup(withoutArm)}`);
const caseSet = ({ run }) =>
  run.cases
    .map((entry) => entry.name)
    .toSorted()
    .join(' ');
if (caseSet(withArm) !== caseSet(withoutArm))
  fail(
    `the arms ran different cases: with [${caseSet(withArm)}]; without [${caseSet(withoutArm)}]`,
  );
if (!caseSet(withArm)) fail('the arms ran no cases');

const tally = ({ run }, name) => {
  const attempts = run.cases.find((entry) => entry.name === name).arms.with;
  return {
    passed: attempts.filter((attempt) => attempt.passed).length,
    attempts: attempts.length,
    cost: attempts.reduce((sum, attempt) => sum + attempt.costUsd, 0),
    judgeCost: attempts.reduce((sum, attempt) => sum + attempt.judgeCostUsd, 0),
  };
};
const arm = (row, prefix, counts) => {
  const [low, high] = wilson(counts.passed, counts.attempts);
  Object.assign(row, {
    [`${prefix}passed`]: counts.passed,
    [`${prefix}attempts`]: counts.attempts,
    [`${prefix}rate`]: pct((100 * counts.passed) / counts.attempts),
    [`${prefix}ci_low`]: pct(low),
    [`${prefix}ci_high`]: pct(high),
    [`${prefix}cost_usd`]: counts.cost.toFixed(3),
    [`${prefix}judge_cost_usd`]: counts.judgeCost.toFixed(3),
  });
};
const ran = caseSet(withArm).split(' ');
for (const name of ran)
  if (!rows.some((row) => row.case === name)) fail(`${name}: ran, but has no row in cases.csv`);
for (const row of rows.filter((candidate) => ran.includes(candidate.case))) {
  const under = tally(withArm, row.case);
  const base = tally(withoutArm, row.case);
  // Targets and intervals assume the planned number of attempts in both arms.
  if (under.attempts !== Number(row.planned) || base.attempts !== Number(row.planned))
    fail(`${row.case}: ${under.attempts} and ${base.attempts} attempts, ${row.planned} planned`);
  arm(row, '', under);
  arm(row, 'baseline_', base);
  Object.assign(row, {
    run_started: withArm.run.startedAt,
    run_date: withArm.run.startedAt.slice(0, 10),
    commit,
    agent_model: withArm.run.suite.modelOverride,
    judge_model: withArm.run.suite.judgeModel,
    harness_version: `claude ${withArm.run.claudeVersion}`,
    verdict: under.passed >= neededPasses(row) ? 'met' : 'missed',
    ceiling: base.passed === base.attempts ? 'yes' : 'no',
    gap: pct(100 * (under.passed / under.attempts - base.passed / base.attempts)),
  });
}
const nextReadme = readme(root, readmePath, rows);
writeFileSync(csvPath, toCsv(rows));
writeFileSync(readmePath, nextReadme);
console.log(`recorded ${ran.length} of ${rows.length} cases`);
