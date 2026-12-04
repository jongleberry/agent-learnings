import { expect, it, vi } from 'vitest';
import type { EmbeddingProvider } from '../../server/embeddings.mjs';
import { RateLimiter, fitting, rateLimited } from '../../server/rate-limiter.mjs';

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

it('charges a request larger than the whole token budget the full budget instead of waiting forever', async () => {
  const clock = fakeClock();
  const limiter = new RateLimiter({ requestsPerMinute: 100, tokensPerMinute: 1000 }, clock);
  await limiter.acquire(5000);
  expect(clock.waits).toEqual([]);
  await limiter.acquire(1);
  expect(clock.waits).toEqual([60_000]);
});

const length = (text: string) => text.length;

it('groups items in order so each group fits the budget, and sends an oversized item alone', () => {
  expect(fitting(['aa', 'bb', 'c', 'dddddd', 'e'], length, 5)).toEqual([
    ['aa', 'bb', 'c'],
    ['dddddd'],
    ['e'],
  ]);
  expect(fitting([], length, 5)).toEqual([]);
});

it('rejects waiting and later requests once closed, so a stopping worker sends nothing more', async () => {
  const limiter = new RateLimiter(
    { requestsPerMinute: 1, tokensPerMinute: 1000 },
    { now: () => 0, sleep: () => new Promise(() => undefined) },
  );
  await limiter.acquire(1);
  const waiting = limiter.acquire(1);
  limiter.close();
  await expect(waiting).rejects.toThrow('closed');
  await expect(limiter.acquire(1)).rejects.toThrow('closed');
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
