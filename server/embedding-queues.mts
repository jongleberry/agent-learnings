import { Queue } from 'glide-mq';
import type { ConnectionOptions, JobOptions } from 'glide-mq';
import { z } from 'zod';
import type { LearningVersion } from './embedding-store.mjs';

export const queueNames = {
  embed: 'agent-learnings-embed',
  maintenance: 'agent-learnings-embedding-maintenance',
} as const;

/** Key prefix shared by the API's producers and the worker's consumers. */
export const queuePrefix = 'agent-learnings';

export interface EmbedJob {
  id: string;
  version: number;
}
export const sweepJobSchema = z.object({
  run: z.string().optional(),
  after: z.string().nullish(),
});
export const batchJobSchema = z.object({ batchId: z.string() });
export type SweepJob = z.infer<typeof sweepJobSchema>;
export type BatchJob = z.infer<typeof batchJobSchema>;

/** Valkey connection settings from a redis://, rediss://, valkey:// or valkeys:// URL. */
export function connectionFromUrl(value: string): ConnectionOptions {
  const url = new URL(value);
  const secure = url.protocol === 'rediss:' || url.protocol === 'valkeys:';
  const username = decodeURIComponent(url.username);
  const password = decodeURIComponent(url.password);
  return {
    addresses: [{ host: url.hostname, port: url.port ? Number(url.port) : 6379 }],
    useTLS: secure,
    ...(password ? { credentials: { ...(username ? { username } : {}), password } } : {}),
  };
}

/** The same learning version always has the same job id, so a duplicate enqueue is dropped. */
function embedJobId({ id, version }: LearningVersion): string {
  return `embed-${id}-v${version}`;
}

// A queue holds delivery attempts, not state: finished jobs are removed, and the sweep re-finds
// unfinished work from the learnings table.
const retention = { removeOnComplete: true, removeOnFail: true, priority: 0 } as const;

// The embed queue is dedicated and batch-consumed, so limits live on its worker (concurrency and limiter).
const embedJobOptions = (learning: LearningVersion): JobOptions => ({
  ...retention,
  jobId: embedJobId(learning),
  attempts: 5,
  backoff: { type: 'exponential', delay: 5000, jitter: 0.2 },
});

/** Maintenance jobs run one at a time per kind; a repeat only repeats idempotent work. */
export const maintenanceJobOptions = (
  kind: 'sweep' | 'batch-submit' | 'batch-poll',
  jobId?: string,
): JobOptions => ({
  ...retention,
  ...(jobId ? { jobId } : {}),
  attempts: 3,
  backoff: { type: 'exponential', delay: 10_000, jitter: 0.2 },
  ordering: { key: `embedding:${kind}`, concurrency: 1 },
});

/** The producer side of the embedding queues. The API process uses only this, never the worker. */
export class EmbeddingQueues {
  readonly embed: Queue<EmbedJob>;
  readonly maintenance: Queue<SweepJob | BatchJob | Record<string, never>>;

  constructor(connection: ConnectionOptions, prefix: string) {
    this.embed = new Queue(queueNames.embed, { connection, prefix });
    this.maintenance = new Queue(queueNames.maintenance, { connection, prefix });
  }

  /** Queues one embed job per learning version; versions that already have a job are skipped. */
  async enqueueEmbeds(learnings: LearningVersion[]): Promise<void> {
    if (learnings.length === 0) return;
    await this.embed.addBulk(
      learnings.map((learning) => ({
        name: 'embed',
        data: { id: learning.id, version: learning.version },
        opts: embedJobOptions(learning),
      })),
    );
  }

  async enqueueBatchSubmit(batchId: string): Promise<void> {
    await this.maintenance.add(
      'batch-submit',
      { batchId },
      maintenanceJobOptions('batch-submit', `batch-submit-${batchId}`),
    );
  }

  /** Continues a sweep run after the last learning id of the previous page. */
  async enqueueSweepPage(run: string, after: string): Promise<void> {
    await this.maintenance.add(
      'sweep',
      { run, after },
      maintenanceJobOptions('sweep', `sweep-${run}-${after}`),
    );
  }

  async close(): Promise<void> {
    await Promise.all([this.embed.close(), this.maintenance.close()]);
  }
}
