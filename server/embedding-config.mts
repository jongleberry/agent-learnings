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
    // Provider limit: embeddings requests the worker sends per minute. One request combines up to
    // EMBEDDING_REQUEST_SIZE jobs, so this caps requests, not jobs.
    EMBEDDING_REQUESTS_PER_MINUTE: integer(1, 100_000, 600),
    EMBEDDING_SWEEP_INTERVAL_MS: integer(10_000, 86_400_000, 300_000),
    // Learnings the sweep reads per job; also the largest batch it can submit.
    EMBEDDING_SWEEP_SCAN: integer(1, 2000, 1000),
    // 'off' keeps backlog indexing on the direct embeddings endpoint, so learning text is never
    // uploaded to OpenAI Files (which retains it up to 30 days and is not Zero Data Retention eligible).
    EMBEDDING_BATCH_API: z.enum(['on', 'off']).default('on'),
    // With the Batch API on, a sweep page with at least this many stale learnings goes to it.
    EMBEDDING_BATCH_THRESHOLD: integer(1, 50_000, 500),
    EMBEDDING_BATCH_POLL_INTERVAL_MS: integer(10_000, 86_400_000, 300_000),
  })
  .transform((env) => ({
    valkeyUrl: env.VALKEY_URL,
    model: env.EMBEDDING_MODEL,
    concurrency: env.EMBEDDING_CONCURRENCY,
    requestSize: env.EMBEDDING_REQUEST_SIZE,
    requestsPerMinute: env.EMBEDDING_REQUESTS_PER_MINUTE,
    sweepIntervalMs: env.EMBEDDING_SWEEP_INTERVAL_MS,
    sweepScan: env.EMBEDDING_SWEEP_SCAN,
    batchApi: env.EMBEDDING_BATCH_API === 'on',
    batchThreshold: env.EMBEDDING_BATCH_THRESHOLD,
    batchPollIntervalMs: env.EMBEDDING_BATCH_POLL_INTERVAL_MS,
  }));

export type EmbeddingConfig = z.output<typeof embeddingConfigSchema>;
