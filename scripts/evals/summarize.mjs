// Writes a run's results into plugins/claude-code/evals/cases.csv and regenerates the generated
// tables in plugins/claude-code/evals/README.md from that CSV.
// Usage:
//   node scripts/evals/summarize.mjs --commit <sha>   record results/with.json and results/without.json
//   node scripts/evals/summarize.mjs --check          fail when the CSV and the cases or README differ
// Both arms must come from one session, each with every planned attempt run.
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseCsv, toCsv, wilson } from './cases-csv.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const suite = join(root, 'plugins/claude-code/evals');
const csvPath = join(suite, 'cases.csv');
const readmePath = join(suite, 'README.md');

const pct = (value) => String(Math.round(value));

const caseNames = () =>
  readdirSync(suite, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && existsSync(join(suite, entry.name, 'prompt.md')))
    .map((entry) => entry.name)
    .toSorted();
const promptTags = (name) => {
  const text = readFileSync(join(suite, name, 'prompt.md'), 'utf8');
  return (text.match(/^tags:\s*\[([^\]]*)\]/m)?.[1] ?? '').split(',').map((tag) => tag.trim());
};

const shown = (row, prefix) =>
  row[`${prefix}passed`] === ''
    ? 'not run'
    : `${row[`${prefix}rate`]} [${row[`${prefix}ci_low`]}-${row[`${prefix}ci_high`]}], ${row[`${prefix}passed`]} of ${row[`${prefix}attempts`]}`;
const resultsTable = (rows) => {
  const newest = rows
    .map((row) => row.run_date)
    .toSorted()
    .at(-1);
  const lines = [
    '| Case | Priority | With descriptions | Without descriptions | Gap | Target | Notes |',
    '| ---- | -------- | ----------------- | -------------------- | --- | ------ | ----- |',
  ];
  for (const row of rows) {
    const notes = [
      row.ceiling === 'yes' ? 'ceiling' : '',
      row.group.split(' ').includes('guard') ? 'guard' : '',
      row.run_date !== newest ? `from the ${row.run_date} run` : '',
    ].filter(Boolean);
    lines.push(
      `| ${row.case} | ${row.priority} | ${shown(row, '')} | ${shown(row, 'baseline_')} | ${row.gap} | ${row.target}%, ${row.verdict} | ${notes.join(', ')} |`,
    );
  }
  return lines.join('\n');
};
const checksList = (rows) => rows.map((row) => `- \`${row.case}\`: ${row.checks}`).join('\n');
const replaceBlock = (text, name, body) => {
  const pattern = new RegExp(`(<!-- ${name}:start[^>]*-->\\n)[\\s\\S]*?(<!-- ${name}:end -->)`);
  if (!pattern.test(text)) throw new Error(`README.md has no ${name} block`);
  return text.replace(pattern, `$1\n${body}\n\n$2`);
};
// Formatted with the repository's oxfmt, so `pnpm format` and `--check` agree on the tables.
const format = (text) => {
  const { status, stdout, stderr } = spawnSync(
    join(root, 'node_modules/.bin/oxfmt'),
    [`--stdin-filepath=${readmePath}`],
    { cwd: root, input: text, encoding: 'utf8' },
  );
  if (status !== 0) throw new Error(`oxfmt failed: ${stderr}`);
  return stdout;
};
const readme = (rows) =>
  format(
    replaceBlock(
      replaceBlock(readFileSync(readmePath, 'utf8'), 'results', resultsTable(rows)),
      'checks',
      checksList(rows),
    ),
  );

const rows = parseCsv(readFileSync(csvPath, 'utf8'));
const problems = [];
const names = caseNames();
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
  if (readFileSync(readmePath, 'utf8') !== readme(rows))
    problems.push('README.md tables differ from cases.csv: run scripts/evals/summarize.mjs');
  for (const problem of problems) console.error(problem);
  process.exit(problems.length ? 1 : 0);
}
if (problems.length) {
  for (const problem of problems) console.error(problem);
  process.exit(1);
}

const commit = process.argv[process.argv.indexOf('--commit') + 1];
if (!process.argv.includes('--commit') || !commit) {
  console.error('usage: node scripts/evals/summarize.mjs --commit <sha> | --check');
  process.exit(1);
}
const load = (arm) => JSON.parse(readFileSync(join(suite, 'results', `${arm}.json`), 'utf8'));
const withArm = load('with');
const withoutArm = load('without');
for (const run of [withArm, withoutArm])
  if (run.partial) throw new Error(`run ${run.startedAt} is partial: rerun it before recording`);
// The gap is only the descriptions' effect when everything else about the two arms is the same.
const setup = (run) =>
  `agent ${run.suite.modelOverride}, judge ${run.suite.judgeModel}, claude ${run.claudeVersion}`;
if (setup(withArm) !== setup(withoutArm))
  throw new Error(`the arms differ: with ${setup(withArm)}; without ${setup(withoutArm)}`);
const tally = (run, name) => {
  const attempts = run.cases.find((entry) => entry.name === name)?.arms.with;
  if (!attempts) return undefined;
  return {
    passed: attempts.filter((attempt) => attempt.passed).length,
    attempts: attempts.length,
    cost: attempts.reduce((sum, attempt) => sum + attempt.costUsd + attempt.judgeCostUsd, 0),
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
  });
};
for (const row of rows) {
  const under = tally(withArm, row.case);
  const base = tally(withoutArm, row.case);
  if (!under || !base) continue;
  // Targets and intervals assume the planned number of attempts in both arms.
  if (under.attempts !== Number(row.planned) || base.attempts !== Number(row.planned))
    throw new Error(
      `${row.case}: ${under.attempts} and ${base.attempts} attempts, ${row.planned} planned`,
    );
  arm(row, '', under);
  arm(row, 'baseline_', base);
  // Whole numbers only: a floating-point product can round up one pass too many.
  const needed = Math.floor((Number(row.target) * Number(row.planned) + 99) / 100);
  Object.assign(row, {
    run_date: withArm.startedAt.slice(0, 10),
    commit,
    agent_model: withArm.suite.modelOverride,
    judge_model: withArm.suite.judgeModel,
    harness_version: `claude ${withArm.claudeVersion}`,
    verdict: under.passed >= needed ? 'met' : 'missed',
    ceiling: base.passed === base.attempts ? 'yes' : 'no',
    gap: pct(100 * (under.passed / under.attempts - base.passed / base.attempts)),
    cost_usd: under.cost.toFixed(3),
    baseline_cost_usd: base.cost.toFixed(3),
  });
}
const nextReadme = readme(rows);
writeFileSync(csvPath, toCsv(rows));
writeFileSync(readmePath, nextReadme);
console.log(`recorded ${rows.length} cases; run eval_stats.py on cases.csv for the suite rates`);
