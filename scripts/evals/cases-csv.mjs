// Reads and writes plugins/claude-code/evals/cases.csv: one row per case, metadata then results.
const metadata = ['case', 'group', 'priority', 'weight', 'target', 'planned', 'checks'];
// One string, split, so the column list stays short.
const results = (
  'run_started run_date commit agent_model judge_model harness_version passed attempts rate ci_low ci_high ' +
  'baseline_passed baseline_attempts baseline_rate baseline_ci_low baseline_ci_high verdict ' +
  'ceiling gap cost_usd baseline_cost_usd judge_cost_usd baseline_judge_cost_usd'
).split(' ');
const columns = [...metadata, ...results];

/** Parses RFC 4180 CSV with a header row into objects keyed by column name. */
export const parseCsv = (text) => {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (quoted) {
      if (char === '"' && text[index + 1] === '"') {
        field += '"';
        index += 1;
      } else if (char === '"') quoted = false;
      else field += char;
    } else if (char === '"') quoted = true;
    else if (char === ',') {
      row.push(field);
      field = '';
    } else if (char === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else field += char;
  }
  if (field || row.length) rows.push([...row, field]);
  const [header, ...body] = rows;
  return body.map((values) => Object.fromEntries(header.map((name, i) => [name, values[i] ?? ''])));
};

const quote = (value) => (/[",\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value);
export const toCsv = (rows) => {
  const lines = rows.map((row) => columns.map((name) => quote(String(row[name] ?? ''))).join(','));
  return `${[columns.join(','), ...lines].join('\n')}\n`;
};

const Z = 1.959963984540054;
/** The Wilson score 95% interval of passed over attempts, as two percentages. */
export const wilson = (passed, attempts) => {
  const rate = passed / attempts;
  const denominator = 1 + (Z * Z) / attempts;
  const centre = (rate + (Z * Z) / (2 * attempts)) / denominator;
  const half =
    (Z * Math.sqrt((rate * (1 - rate)) / attempts + (Z * Z) / (4 * attempts ** 2))) / denominator;
  return [Math.max(0, 100 * (centre - half)), Math.min(100, 100 * (centre + half))];
};
