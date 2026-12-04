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
function estimateTokens(inputs: string[]): number {
  return inputs.reduce((sum, text) => sum + Math.ceil(text.length / 3), 0);
}

/**
 * Keeps requests and estimated tokens within per-minute budgets over a sliding 60-second window.
 * Callers wait their turn in arrival order. A request estimated above the whole token budget is
 * charged the full budget, so it goes alone once the window is empty instead of waiting forever.
 */
export class RateLimiter {
  private readonly sent: { at: number; tokens: number }[] = [];
  private turn: Promise<void> = Promise.resolve();
  readonly limits: RateLimits;
  private readonly clock: Clock;

  constructor(limits: RateLimits, clock: Clock = systemClock) {
    this.limits = limits;
    this.clock = clock;
  }

  /** Resolves when a request of `tokens` fits the budgets; the request is then counted. */
  acquire(tokens: number): Promise<void> {
    const mine = this.turn.then(() => this.wait(Math.min(tokens, this.limits.tokensPerMinute)));
    this.turn = mine;
    return mine;
  }

  private async wait(tokens: number): Promise<void> {
    for (;;) {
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
      await this.clock.sleep(this.sent[0]!.at + windowMs - now);
    }
  }
}

/** Splits inputs, in order, into requests whose estimate fits the token budget. */
function fitting(inputs: string[], budget: number): string[][] {
  const requests: string[][] = [];
  let tokens = Infinity;
  for (const input of inputs) {
    const cost = estimateTokens([input]);
    if (tokens + cost > budget) {
      requests.push([]);
      tokens = 0;
    }
    requests.at(-1)!.push(input);
    tokens += cost;
  }
  return requests;
}

/**
 * The provider with every embeddings request held to the limiter's budgets first. Inputs whose
 * combined estimate exceeds the token budget are sent as several requests, each within it. A
 * single input estimated above the whole budget goes alone, once the window is empty.
 */
export function rateLimited(provider: EmbeddingProvider, limiter: RateLimiter): EmbeddingProvider {
  return {
    model: provider.model,
    async embed(inputs, timeoutMs) {
      const vectors: number[][] = [];
      for (const request of fitting(inputs, limiter.limits.tokensPerMinute)) {
        // oxlint-disable-next-line no-await-in-loop -- each request waits for its own permit
        await limiter.acquire(estimateTokens(request));
        // oxlint-disable-next-line no-await-in-loop -- see above
        vectors.push(...(await provider.embed(request, timeoutMs)));
      }
      return vectors;
    },
  };
}
