import { setTimeout } from 'node:timers/promises';
import { expect, it, vi } from 'vitest';
import type { EmbeddingProvider } from '../../server/embeddings.mjs';
import { RateLimiter, fitting, rateLimited } from '../../server/rate-limiter.mjs';

vi.mock('node:timers/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:timers/promises')>();
  return { ...actual, setTimeout: vi.fn(actual.setTimeout) };
});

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
  const { signal } = new AbortController();
  await expect(limited.embed(['abcdef', 'abc'], 1000, signal)).resolves.toEqual([[1], [1]]);
  await limited.embed(['abcd', ''], 1000, undefined, 'query');
  // Tokens are estimated on the high side: one per three characters, rounded up per input.
  expect(acquire.mock.calls).toEqual([
    [3, signal],
    [2, undefined],
  ]);
  expect(embed.mock.calls).toEqual([
    [['abcdef', 'abc'], 1000, signal, undefined],
    [['abcd', ''], 1000, undefined, 'query'],
  ]);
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

it('rejects a request already aborted before counting it', async () => {
  const clock = fakeClock();
  const limiter = new RateLimiter({ requestsPerMinute: 1, tokensPerMinute: 1000 }, clock);
  await expect(limiter.acquire(1, AbortSignal.abort(new Error('stopped')))).rejects.toThrow(
    'stopped',
  );
  // Nothing was counted, so the one-request budget is still free and this does not sleep.
  await limiter.acquire(1);
  expect(clock.waits).toEqual([]);
});

it('passes the signal to the clock sleep and rejects when it aborts', async () => {
  const sleeps: (AbortSignal | undefined)[] = [];
  const limiter = new RateLimiter(
    { requestsPerMinute: 1, tokensPerMinute: 1000 },
    {
      now: () => 0,
      sleep: (_ms, signal) => {
        sleeps.push(signal);
        return new Promise((_resolve, reject) => {
          signal?.addEventListener('abort', () => reject(signal.reason), { once: true });
        });
      },
    },
  );
  await limiter.acquire(1);
  const controller = new AbortController();
  const waiting = limiter.acquire(1, controller.signal);
  await vi.waitFor(() => expect(sleeps).toEqual([controller.signal]));
  controller.abort(new Error('closing'));
  await expect(waiting).rejects.toThrow('closing');
});

it('does not let an aborted waiter reject or block the next one', async () => {
  const clock = fakeClock();
  const limiter = new RateLimiter({ requestsPerMinute: 1, tokensPerMinute: 1000 }, clock);
  await limiter.acquire(1);
  const controller = new AbortController();
  const aborted = limiter.acquire(1, controller.signal);
  const next = limiter.acquire(1);
  controller.abort(new Error('closing'));
  await expect(aborted).rejects.toThrow('closing');
  await expect(next).resolves.toBeUndefined();
});

const timers = () => process.getActiveResourcesInfo().filter((name) => name === 'Timeout').length;

it('clears the pending timer when a waiting request is aborted', async () => {
  const limiter = new RateLimiter({ requestsPerMinute: 1, tokensPerMinute: 1000 });
  await limiter.acquire(1);
  const before = timers();
  const controller = new AbortController();
  const waiting = limiter.acquire(1, controller.signal);
  const rejection = expect(waiting).rejects.toThrow();
  await new Promise((resolve) => setImmediate(resolve));
  expect(timers()).toBe(before + 1);
  controller.abort();
  await rejection;
  expect(timers()).toBe(before);
});

it('waits on the system clock by default, for the rest of the window', async () => {
  let sleepMs: unknown;
  vi.mocked(setTimeout).mockImplementationOnce(async (ms) => {
    sleepMs = ms;
    throw new Error('slept');
  });
  const limiter = new RateLimiter({ requestsPerMinute: 1, tokensPerMinute: 1000 });
  await limiter.acquire(1);
  await expect(limiter.acquire(1)).rejects.toThrow('slept');
  expect(sleepMs).toBeGreaterThan(59_000);
  expect(sleepMs).toBeLessThanOrEqual(60_000);
});
