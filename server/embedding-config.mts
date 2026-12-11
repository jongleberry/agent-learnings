import { z } from 'zod';
import { geminiMaxBatch } from './gemini.mjs';

const integer = (min: number, max: number, fallback: number) =>
  z.coerce.number().int().min(min).max(max).default(fallback);

/** The model each provider embeds with unless `EMBEDDING_MODEL` names another. */
const defaultModels = {
  openai: 'text-embedding-3-small',
  gemini: 'gemini-embedding-001',
} as const;

/** Queue and embedding settings. Every bound has a validated default and a hard maximum. */
export const embeddingConfigSchema = z
  .object({
    VALKEY_URL: z.url({ protocol: /^(?:redis|rediss|valkey|valkeys)$/ }).optional(),
    // Who embeds: OpenAI with OPENAI_API_KEY, or the Gemini API with GEMINI_API_KEY.
    EMBEDDING_PROVIDER: z.enum(['openai', 'gemini']).default('openai'),
    // Empty means the provider's default, so Compose can pass it through unset.
    EMBEDDING_MODEL: z.string().optional(),
    // Jobs a worker runs at once, and jobs it combines into one embeddings request.
    EMBEDDING_CONCURRENCY: integer(1, 32, 4),
    EMBEDDING_REQUEST_SIZE: integer(1, 256, 32),
    // Stay under the provider's rate limits for the embedding model: requests the worker sends per
    // minute (one request combines up to EMBEDDING_REQUEST_SIZE learnings) and estimated input
    // tokens per minute. Set both below your account's limits.
    EMBEDDING_REQUESTS_PER_MINUTE: integer(1, 100_000, 500),
    EMBEDDING_TOKENS_PER_MINUTE: integer(1000, 100_000_000, 500_000),
    EMBEDDING_SWEEP_INTERVAL_MS: integer(10_000, 86_400_000, 300_000),
    // Learnings the sweep reads per job.
    EMBEDDING_SWEEP_SCAN: integer(1, 2000, 1000),
  })
  .refine(
    (env) => env.EMBEDDING_PROVIDER !== 'gemini' || env.EMBEDDING_REQUEST_SIZE <= geminiMaxBatch,
    {
      message: `Gemini embeds at most ${geminiMaxBatch} texts per request`,
      path: ['EMBEDDING_REQUEST_SIZE'],
    },
  )
  .transform((env) => ({
    valkeyUrl: env.VALKEY_URL,
    provider: env.EMBEDDING_PROVIDER,
    // Gemini lists its models as `models/<id>`; the id alone is what the API path and stored vectors use.
    model: (env.EMBEDDING_MODEL || defaultModels[env.EMBEDDING_PROVIDER]).replace(/^models\//, ''),
    concurrency: env.EMBEDDING_CONCURRENCY,
    requestSize: env.EMBEDDING_REQUEST_SIZE,
    requestsPerMinute: env.EMBEDDING_REQUESTS_PER_MINUTE,
    tokensPerMinute: env.EMBEDDING_TOKENS_PER_MINUTE,
    sweepIntervalMs: env.EMBEDDING_SWEEP_INTERVAL_MS,
    sweepScan: env.EMBEDDING_SWEEP_SCAN,
  }));

export type EmbeddingConfig = z.output<typeof embeddingConfigSchema>;
