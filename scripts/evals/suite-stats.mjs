// Suite-level pass rates with 95% bootstrap intervals, by the method of the ratchet-workflows
// evals skill's eval_stats.py: draw cases with replacement, draw each drawn case's rate from
// Beta(passed + 1/2, failed + 1/2), and take the 2.5th and 97.5th percentiles of 10,000 means.
// The generator is seeded, so the README regenerates to the same numbers; they differ from
// eval_stats.py's in the last digit at most, since the two use different random generators.
const DRAWS = 10_000;

/** mulberry32: a small seeded generator of uniform numbers in [0, 1). */
const generator = (seed) => {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4_294_967_296;
  };
};
const normal = (uniform) =>
  Math.sqrt(-2 * Math.log(1 - uniform())) * Math.cos(2 * Math.PI * uniform());
/** Marsaglia and Tsang's gamma sampler, with the shape-below-one boost. */
const gamma = (uniform, shape) => {
  if (shape < 1) return gamma(uniform, shape + 1) * (1 - uniform()) ** (1 / shape);
  const d = shape - 1 / 3;
  const c = 1 / Math.sqrt(9 * d);
  for (;;) {
    const x = normal(uniform);
    const v = (1 + c * x) ** 3;
    if (v > 0 && Math.log(1 - uniform()) < 0.5 * x * x + d - d * v + d * Math.log(v)) return d * v;
  }
};
const rate = (uniform, { passed, attempts }) => {
  const a = gamma(uniform, passed + 0.5);
  return a / (a + gamma(uniform, attempts - passed + 0.5));
};
const percentiles = (values) => {
  const sorted = values.toSorted((a, b) => a - b);
  return [sorted[Math.floor(0.025 * sorted.length)], sorted[Math.floor(0.975 * sorted.length) - 1]];
};
const pick = (uniform, items) => items[Math.floor(uniform() * items.length)];

/**
 * The mean pass rate over cases, each `{passed, attempts, weight}`, with its interval: three
 * percentages, mean, low and high. Pass `weighted: false` to weigh every case alike.
 */
export const suiteRate = (cases, { weighted }) => {
  const weightOf = (entry) => (weighted ? entry.weight : 1);
  const uniform = generator(0);
  const means = Array.from({ length: DRAWS }, () => {
    const drawn = cases.map(() => pick(uniform, cases));
    const total = drawn.reduce((sum, entry) => sum + weightOf(entry), 0);
    return drawn.reduce((sum, entry) => sum + weightOf(entry) * rate(uniform, entry), 0) / total;
  });
  const total = cases.reduce((sum, entry) => sum + weightOf(entry), 0);
  const mean =
    cases.reduce((sum, entry) => sum + (weightOf(entry) * entry.passed) / entry.attempts, 0) /
    total;
  return [100 * mean, ...percentiles(means).map((value) => 100 * value)];
};

/**
 * The mean gap between two arms over cases, each `[underTest, baseline]` of `{passed, attempts}`,
 * drawing both arms of a case together: three percentage-point values, gap, low and high.
 */
export const gapRate = (pairs) => {
  const uniform = generator(0);
  const gaps = Array.from({ length: DRAWS }, () => {
    let total = 0;
    for (let index = 0; index < pairs.length; index += 1) {
      const [test, base] = pick(uniform, pairs);
      total += rate(uniform, test) - rate(uniform, base);
    }
    return total / pairs.length;
  });
  const gap =
    pairs.reduce(
      (sum, [test, base]) => sum + test.passed / test.attempts - base.passed / base.attempts,
      0,
    ) / pairs.length;
  return [100 * gap, ...percentiles(gaps).map((value) => 100 * value)];
};
