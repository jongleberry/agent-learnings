import { UnrecoverableError, Worker } from 'glide-mq';
import type { ConnectionOptions, Job } from 'glide-mq';
import type { EmbeddingConfig } from './embedding-config.mjs';
import { pollBatches, submitBatch } from './embedding-batches.mjs';
import { embedVersions, sweepPage } from './embedding-jobs.mjs';
import type { JobContext } from './embedding-jobs.mjs';
import {
  EmbeddingQueues,
  batchJobSchema,
  maintenanceJobOptions,
  queueNames,
  sweepJobSchema,
} from './embedding-queues.mjs';
import type { BatchJob, EmbedJob, SweepJob } from './embedding-queues.mjs';
import type { EmbeddingStore } from './embedding-store.mjs';
import { ProviderError, describeError } from './embeddings.mjs';
import type { EmbeddingProvider } from './embeddings.mjs';

// A closing worker waits out one blocking read, and delayed retries and schedules are promoted on this
// interval; one second keeps shutdown and retry latency short at negligible Valkey load.
const pollTiming = { blockTimeout: 1000, promotionInterval: 1000 } as const;
// glide-mq keeps schedule definitions in Valkey, so a flushed or restored Valkey loses them. The
// worker checks for missing ones at least this often and writes them back.
const scheduleCheckMs = 60_000;

export interface EmbeddingWorker {
  /** The glide-mq consumers, for health checks and event inspection. */
  readonly consumers: { embed: Worker; maintenance: Worker };
  close(): Promise<void>;
}

/** A request the provider rejected as invalid fails the job at once instead of spending retries. */
function jobError(error: unknown): unknown {
  return error instanceof ProviderError && !error.retryable
    ? new UnrecoverableError(error.message)
    : error;
}

/** Logs a failed job with provider context (never content or keys), then fails it. */
async function guarded<T>(queue: string, job: string, attempt: number, work: () => Promise<T>) {
  try {
    return await work();
  } catch (error) {
    console.error('Agent Learnings embedding job failed', {
      queue,
      job,
      attempt,
      ...describeError(error),
    });
    throw jobError(error);
  }
}

function logWorkerError(queue: string) {
  return (error: Error) => {
    console.error('Agent Learnings embedding worker error', { queue, ...describeError(error) });
  };
}

/**
 * Starts the embed consumer, the maintenance consumer, and the repeating sweep and batch poll.
 * Embed jobs are combined into one provider request and rate limited as the provider requires.
 */
export async function startEmbeddingWorker(options: {
  connection: ConnectionOptions;
  prefix: string;
  store: EmbeddingStore;
  provider: EmbeddingProvider;
  config: EmbeddingConfig;
}): Promise<EmbeddingWorker> {
  const { connection, store, provider, config } = options;
  const queues = new EmbeddingQueues(connection, options.prefix);
  const context: JobContext = { store, provider, queue: queues, config };

  const embedWorker = new Worker<EmbedJob, null>(
    queueNames.embed,
    async (jobs: Job<EmbedJob, null>[]) => {
      await guarded(queueNames.embed, 'embed', jobs[0]!.attemptsMade, () =>
        embedVersions(
          context,
          jobs.map((job) => job.data),
        ),
      );
      return jobs.map(() => null);
    },
    {
      connection,
      prefix: options.prefix,
      ...pollTiming,
      concurrency: config.concurrency,
      batch: { size: config.requestSize, timeout: 500 },
      limiter: { max: config.requestsPerMinute, duration: 60_000 },
    },
  );
  const maintenanceWorker = new Worker<SweepJob | BatchJob | Record<string, never>, null>(
    queueNames.maintenance,
    async (job: Job<SweepJob | BatchJob | Record<string, never>, null>) => {
      await guarded(queueNames.maintenance, job.name, job.attemptsMade, async () => {
        if (job.name === 'sweep') await sweepPage(context, sweepJobSchema.parse(job.data));
        else if (job.name === 'batch-submit')
          await submitBatch(context, batchJobSchema.parse(job.data).batchId);
        else await pollBatches(context);
      });
      return null;
    },
    { connection, prefix: options.prefix, ...pollTiming, concurrency: 2 },
  );
  embedWorker.on('error', logWorkerError(queueNames.embed));
  maintenanceWorker.on('error', logWorkerError(queueNames.maintenance));

  const schedules = [
    ['sweep', config.sweepIntervalMs],
    ['batch-poll', config.batchPollIntervalMs],
  ] as const;
  /** Writes each recurring job's schedule; with `onlyMissing`, leaves existing schedules alone. */
  async function writeSchedules(onlyMissing: boolean) {
    for (const [name, every] of schedules) {
      // oxlint-disable-next-line no-await-in-loop -- two writes, in order
      if (onlyMissing && (await queues.maintenance.getJobScheduler(name))) continue;
      // oxlint-disable-next-line no-await-in-loop -- see above
      await queues.maintenance.upsertJobScheduler(
        name,
        { every },
        { name, data: {}, opts: maintenanceJobOptions(name) },
      );
    }
  }
  let reconciler: NodeJS.Timeout | undefined;
  async function closeAll() {
    clearInterval(reconciler);
    await Promise.all([embedWorker.close(), maintenanceWorker.close()]);
    await queues.close();
  }
  try {
    await Promise.all([embedWorker.waitUntilReady(), maintenanceWorker.waitUntilReady()]);
    await writeSchedules(false);
  } catch (error) {
    // A worker without both consumers or its schedules is incomplete: stop so the process can exit.
    await closeAll();
    throw error;
  }
  reconciler = setInterval(
    () => {
      writeSchedules(true).catch(logWorkerError(queueNames.maintenance));
    },
    Math.min(scheduleCheckMs, ...schedules.map(([, every]) => every)),
  );

  return { consumers: { embed: embedWorker, maintenance: maintenanceWorker }, close: closeAll };
}
