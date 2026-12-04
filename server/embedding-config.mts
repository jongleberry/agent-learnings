import { z } from 'zod';

const integer = (min: number, max: number, fallback: number) =>
  z.coerce.number().int().min(min).max(max).default(fallback);

/** Queue and embedding settings. Every bound has a validated default and a hard maximum. */
export const embeddingConfigSchema = z
  .object({
    VALKEY_URL: z.url({ protocol: /^(?:redis|rediss|valkey|valkeys)$/ }).optional(),
    EMBEDDING_MODEL: z.string().min(1).default('text-embedding-3-small'),
    // Jobs a worker runs at once, and jobs it combines into one embeddings request.
    EMBEDDING_CONCURRENCY: integer(1, 32, 4),
    EMBEDDING_REQUEST_SIZE: integer(1, 256, 32),
    // Stay under the OpenAI rate limits for the embedding model: requests the worker sends per
    // minute (one request combines up to EMBEDDING_REQUEST_SIZE learnings) and estimated input
    // tokens per minute. Set both below your account's limits.
    EMBEDDING_REQUESTS_PER_MINUTE: integer(1, 100_000, 500),
    EMBEDDING_TOKENS_PER_MINUTE: integer(1000, 100_000_000, 500_000),
    EMBEDDING_SWEEP_INTERVAL_MS: integer(10_000, 86_400_000, 300_000),
    // Learnings the sweep reads per job.
    EMBEDDING_SWEEP_SCAN: integer(1, 2000, 1000),
  })
  .transform((env) => ({
    valkeyUrl: env.VALKEY_URL,
    model: env.EMBEDDING_MODEL,
    concurrency: env.EMBEDDING_CONCURRENCY,
    requestSize: env.EMBEDDING_REQUEST_SIZE,
    requestsPerMinute: env.EMBEDDING_REQUESTS_PER_MINUTE,
    tokensPerMinute: env.EMBEDDING_TOKENS_PER_MINUTE,
    sweepIntervalMs: env.EMBEDDING_SWEEP_INTERVAL_MS,
    sweepScan: env.EMBEDDING_SWEEP_SCAN,
  }));

export type EmbeddingConfig = z.output<typeof embeddingConfigSchema>;
