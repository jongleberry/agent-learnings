// Builds the generated blocks of plugins/claude-code/evals/README.md from cases.csv rows: the
// run's headline (setup, cost, suite rates), the per-case results table, and the case list.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gapRate, suiteRate } from './suite-stats.mjs';

const pct = (value) => String(Math.round(value));
const signed = (value) => `${value > 0 ? '+' : ''}${pct(value)}`;
/**
 * A run is the session that started the arm under test, so two runs on one day, commit, and
 * model are still told apart.
 */
const runOf = (row) => row.run_started;
const runName = (row) => `${row.run_started} (\`${row.commit}\`, ${row.agent_model})`;
/** The passes a case needs to meet its target, in whole numbers so no float rounds one up. */
export const neededPasses = (row) =>
  Math.floor((Number(row.target) * Number(row.planned) + 99) / 100);

const counts = (row, prefix) => ({
  passed: Number(row[`${prefix}passed`]),
  attempts: Number(row[`${prefix}attempts`]),
  weight: Number(row.weight),
});
const shown = (row, prefix) =>
  row[`${prefix}passed`] === ''
    ? 'not run'
    : `${row[`${prefix}rate`]} [${row[`${prefix}ci_low`]}-${row[`${prefix}ci_high`]}], ${row[`${prefix}passed`]} of ${row[`${prefix}attempts`]}`;
const interval = ([mean, low, high]) => `${pct(mean)} [${pct(low)}-${pct(high)}]`;
const dollars = (rows, column) =>
  `$${rows.reduce((sum, row) => sum + Number(row[column] || 0), 0).toFixed(2)}`;

const newestRun = (rows) => {
  const measured = rows.filter((row) => row.passed !== '');
  return measured
    .toSorted((a, b) => (runOf(a) < runOf(b) ? -1 : runOf(a) > runOf(b) ? 1 : 0))
    .at(-1);
};

const runBlock = (rows) => {
  const newest = newestRun(rows);
  if (!newest) return 'No run recorded yet.';
  const run = rows.filter((row) => runOf(row) === runOf(newest));
  const carried = rows.length - run.length;
  const setup = `Run started ${newest.run_started} on commit \`${newest.commit}\`. Agent \`${newest.agent_model}\`, judge \`${newest.judge_model}\` (it plays the \`type: agent\` mocks; no case uses a model-judged grader). ${newest.harness_version.replace(/^claude /, 'Claude Code ')}. ${newest.planned} attempts per case in each arm, both arms in one session. Cost: agent ${dollars(run, 'cost_usd')} with descriptions and ${dollars(run, 'baseline_cost_usd')} without; judging ${dollars(run, 'judge_cost_usd')} and ${dollars(run, 'baseline_judge_cost_usd')}. The runner's JSON does not report what the \`type: agent\` mocks cost.`;
  // Suite rates and a gap describe the whole suite, so only a run of every case has them.
  if (carried)
    return `${setup} It ran ${run.length} of the ${rows.length} cases, so it has no suite rate or gap: see each case's row below, where rows from other runs are marked. Run every case in both arms for suite rates.`;
  const arms = ['', 'baseline_'].map((prefix) => run.map((row) => counts(row, prefix)));
  const attempts = arms.map((cases) => cases.reduce((sum, entry) => sum + entry.attempts, 0));
  const passes = arms.map((cases) => cases.reduce((sum, entry) => sum + entry.passed, 0));
  const met = ['', 'baseline_'].map(
    (prefix) => run.filter((row) => Number(row[`${prefix}passed`]) >= neededPasses(row)).length,
  );
  const [gap, low, high] = gapRate(arms[0].map((entry, index) => [entry, arms[1][index]]));
  return [
    setup,
    '',
    '|                                 | With descriptions | Without descriptions |',
    '| ------------------------------- | ----------------- | -------------------- |',
    `| Pass rate | ${interval(suiteRate(arms[0], { weighted: false }))}, ${passes[0]} of ${attempts[0]} | ${interval(suiteRate(arms[1], { weighted: false }))}, ${passes[1]} of ${attempts[1]} |`,
    `| Weighted pass rate (4, 3, 2, 1) | ${interval(suiteRate(arms[0], { weighted: true }))} | ${interval(suiteRate(arms[1], { weighted: true }))} |`,
    `| Cases that met their target | ${met[0]} of ${run.length} | ${met[1]} of ${run.length} |`,
    '',
    `The gap is ${signed(gap)} [${signed(low)} to ${signed(high)}]; ${low <= 0 && high >= 0 ? `its interval includes 0, so ${newest.planned} attempts do not show a difference over the whole suite` : 'its interval excludes 0'}. Intervals are 95%: Wilson per case, and for the suite rates a seeded bootstrap over cases with a Beta draw per case (the method of the evals skill's \`eval_stats.py\`), which is why a suite at 100 has an upper bound below it.`,
  ].join('\n');
};

const resultsTable = (rows) => {
  const newest = newestRun(rows);
  const lines = [
    '| Case | Priority | With descriptions | Without descriptions | Gap | Target | Notes |',
    '| ---- | -------- | ----------------- | -------------------- | --- | ------ | ----- |',
  ];
  for (const row of rows) {
    const notes = [
      row.ceiling === 'yes' ? 'ceiling' : '',
      row.group.split(' ').includes('guard') ? 'guard' : '',
      newest && row.passed !== '' && runOf(row) !== runOf(newest)
        ? `from the run started ${runName(row)}`
        : '',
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
  // A function, so a `$` in the body (a cost) is not read as a replacement pattern.
  return text.replace(pattern, (_match, start, end) => `${start}\n${body}\n\n${end}`);
};

/** The README with every generated block rebuilt, formatted by the repository's oxfmt. */
export const readme = (root, readmePath, rows) => {
  let text = readFileSync(readmePath, 'utf8');
  text = replaceBlock(text, 'run', runBlock(rows));
  text = replaceBlock(text, 'results', resultsTable(rows));
  text = replaceBlock(text, 'checks', checksList(rows));
  const { status, stdout, stderr } = spawnSync(
    join(root, 'node_modules/.bin/oxfmt'),
    [`--stdin-filepath=${readmePath}`],
    { cwd: root, input: text, encoding: 'utf8' },
  );
  if (status !== 0) throw new Error(`oxfmt failed: ${stderr}`);
  return stdout;
};
