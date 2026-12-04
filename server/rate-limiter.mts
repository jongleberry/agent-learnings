import type { EmbeddingProvider } from './embeddings.mjs';

export interface RateLimits {
  requestsPerMinute: number;
  tokensPerMinute: number;
}

interface Clock {
  now(): number;
  sleep(ms: number): Promise<unknown>;
}

const windowMs = 60_000;
const systemClock: Clock = {
  now: () => Date.now(),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
};

/**
 * Input tokens for a request, estimated from its length. OpenAI's tokenizers average about four
 * characters per token for English, so three overestimates: the limiter errs on the slow side.
 */
export function estimateTokens(inputs: string[]): number {
  return inputs.reduce((sum, text) => sum + Math.ceil(text.length / 3), 0);
}

/** Splits items, in order, into groups whose summed cost fits the budget; an item over it goes alone. */
export function fitting<T>(items: T[], cost: (item: T) => number, budget: number): T[][] {
  const groups: T[][] = [];
  let used = Infinity;
  for (const item of items) {
    const itemCost = cost(item);
    if (used + itemCost > budget) {
      groups.push([]);
      used = 0;
    }
    groups.at(-1)!.push(item);
    used += itemCost;
  }
  return groups;
}

/**
 * Keeps requests and estimated tokens within per-minute budgets over a sliding 60-second window.
 * Callers wait their turn in arrival order. A request estimated above the whole token budget is
 * charged the full budget, so it goes alone once the window is empty instead of waiting forever.
 */
export class RateLimiter {
  private readonly sent: { at: number; tokens: number }[] = [];
  private turn: Promise<void> = Promise.resolve();
  private closed = false;
  private readonly stopping = Promise.withResolvers<void>();
  readonly limits: RateLimits;
  private readonly clock: Clock;

  constructor(limits: RateLimits, clock: Clock = systemClock) {
    this.limits = limits;
    this.clock = clock;
  }

  /** Rejects every waiting and later request, so a stopping worker sends nothing more. */
  close(): void {
    this.closed = true;
    this.stopping.resolve();
  }

  /** Resolves when a request of `tokens` fits the budgets; the request is then counted. */
  acquire(tokens: number): Promise<void> {
    const mine = this.turn.then(() => this.wait(Math.min(tokens, this.limits.tokensPerMinute)));
    this.turn = mine;
    return mine;
  }

  private async wait(tokens: number): Promise<void> {
    for (;;) {
      if (this.closed) throw new Error('The embedding rate limiter is closed');
      const now = this.clock.now();
      while (this.sent[0] && this.sent[0].at <= now - windowMs) this.sent.shift();
      const used = this.sent.reduce((sum, request) => sum + request.tokens, 0);
      if (
        this.sent.length < this.limits.requestsPerMinute &&
        used + tokens <= this.limits.tokensPerMinute
      ) {
        this.sent.push({ at: now, tokens });
        return;
      }
      // Something in the window blocks this request; wait until the oldest entry leaves it.
      // oxlint-disable-next-line no-await-in-loop -- waiting is the point
      await Promise.race([
        this.clock.sleep(this.sent[0]!.at + windowMs - now),
        this.stopping.promise,
      ]);
    }
  }
}

/** The provider with every embeddings request held to the limiter's budgets first. */
export function rateLimited(provider: EmbeddingProvider, limiter: RateLimiter): EmbeddingProvider {
  return {
    model: provider.model,
    async embed(inputs, timeoutMs) {
      await limiter.acquire(estimateTokens(inputs));
      return provider.embed(inputs, timeoutMs);
    },
  };
}
