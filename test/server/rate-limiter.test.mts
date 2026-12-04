import { expect, it, vi } from 'vitest';
import type { EmbeddingProvider } from '../../server/embeddings.mjs';
import { RateLimiter, rateLimited } from '../../server/rate-limiter.mjs';

/** A clock that only moves when the limiter sleeps, recording each wait. */
function fakeClock() {
  let now = 0;
  const waits: number[] = [];
  return {
    waits,
    now: () => now,
    sleep: async (ms: number) => {
      waits.push(ms);
      now += ms;
    },
  };
}

it('holds requests to the per-minute request budget over a sliding window', async () => {
  const clock = fakeClock();
  const limiter = new RateLimiter({ requestsPerMinute: 2, tokensPerMinute: 1_000_000 }, clock);
  await limiter.acquire(1);
  await limiter.acquire(1);
  expect(clock.waits).toEqual([]);
  // The third request waits until the first leaves the 60-second window.
  await limiter.acquire(1);
  expect(clock.waits).toEqual([60_000]);
});

it('holds requests to the per-minute token budget', async () => {
  const clock = fakeClock();
  const limiter = new RateLimiter({ requestsPerMinute: 100, tokensPerMinute: 1000 }, clock);
  await limiter.acquire(600);
  await limiter.acquire(400);
  expect(clock.waits).toEqual([]);
  await limiter.acquire(1);
  expect(clock.waits).toEqual([60_000]);
});

it('lets a request larger than the whole token budget through alone instead of waiting forever', async () => {
  const clock = fakeClock();
  const limiter = new RateLimiter({ requestsPerMinute: 100, tokensPerMinute: 1000 }, clock);
  await limiter.acquire(5000);
  expect(clock.waits).toEqual([]);
  await limiter.acquire(1);
  expect(clock.waits).toEqual([60_000]);
});

it('serves concurrent callers in arrival order', async () => {
  const clock = fakeClock();
  const limiter = new RateLimiter({ requestsPerMinute: 1, tokensPerMinute: 1_000_000 }, clock);
  const order: number[] = [];
  await Promise.all([1, 2, 3].map((n) => limiter.acquire(1).then(() => order.push(n))));
  expect(order).toEqual([1, 2, 3]);
  expect(clock.waits).toEqual([60_000, 60_000]);
});

it('waits for the limiter before every provider request, including one-input retries', async () => {
  const limiter = new RateLimiter({ requestsPerMinute: 10, tokensPerMinute: 1000 });
  const acquire = vi.spyOn(limiter, 'acquire');
  const embed = vi.fn(async (inputs: string[]) => inputs.map(() => [1]));
  const provider: EmbeddingProvider = { model: 'm', embed };
  const limited = rateLimited(provider, limiter);
  expect(limited.model).toBe('m');
  await expect(limited.embed(['abcdef', 'abc'], 1000)).resolves.toEqual([[1], [1]]);
  await limited.embed(['abcd', ''], 1000);
  // Tokens are estimated on the high side: one per three characters, rounded up per input.
  expect(acquire.mock.calls).toEqual([[3], [2]]);
  expect(embed).toHaveBeenCalledTimes(2);
});

it('splits inputs over the token budget into requests that each fit, in order', async () => {
  const clock = fakeClock();
  const limiter = new RateLimiter({ requestsPerMinute: 100, tokensPerMinute: 1000 }, clock);
  const embed = vi.fn(async (inputs: string[]) => inputs.map((text) => [text.length]));
  const limited = rateLimited({ model: 'm', embed }, limiter);
  // 600 estimated tokens each: together they exceed the budget, so they go a minute apart.
  const [a, b, huge] = ['a'.repeat(1800), 'b'.repeat(1800), 'c'.repeat(6000)];
  await expect(limited.embed([a, b], 1000)).resolves.toEqual([[1800], [1800]]);
  expect(embed.mock.calls.map(([inputs]) => inputs)).toEqual([[a], [b]]);
  expect(clock.waits).toEqual([60_000]);
  // One input above the whole budget is sent alone, after the window clears.
  await limited.embed(['d', huge, 'e'], 1000);
  expect(embed.mock.calls.slice(2).map(([inputs]) => inputs)).toEqual([['d'], [huge], ['e']]);
});

it('waits on the system clock by default', async () => {
  vi.useFakeTimers();
  try {
    const limiter = new RateLimiter({ requestsPerMinute: 1, tokensPerMinute: 1000 });
    await limiter.acquire(1);
    let done = false;
    const second = limiter.acquire(1).then(() => {
      done = true;
      return done;
    });
    await vi.advanceTimersByTimeAsync(59_999);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await second;
    expect(done).toBe(true);
  } finally {
    vi.useRealTimers();
  }
});
