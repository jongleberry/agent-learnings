import { UnrecoverableError, Worker } from 'glide-mq';
import type { ConnectionOptions, Job } from 'glide-mq';
import type { EmbeddingConfig } from './embedding-config.mjs';
import { embedVersions, sweepPage } from './embedding-jobs.mjs';
import type { JobContext } from './embedding-jobs.mjs';
import {
  EmbeddingQueues,
  maintenanceJobOptions,
  queueNames,
  sweepJobSchema,
} from './embedding-queues.mjs';
import type { EmbedJob, SweepJob } from './embedding-queues.mjs';
import type { EmbeddingStore } from './embedding-store.mjs';
import { ProviderError, describeError } from './embeddings.mjs';
import type { EmbeddingProvider } from './embeddings.mjs';
import { RateLimiter, rateLimited } from './rate-limiter.mjs';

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

/**
 * The error glide-mq stores in Valkey with the failed job: only the sanitized fields that are
 * logged, never the original message, which can echo a request header. A request the provider
 * rejected as invalid fails the job at once instead of spending retries.
 */
function jobError(error: unknown): Error {
  const message = `Embedding job failed: ${JSON.stringify(describeError(error))}`;
  return error instanceof ProviderError && !error.retryable
    ? new UnrecoverableError(message)
    : new Error(message);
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
 * Starts the embed consumer, the maintenance consumer, and the repeating sweep. Embed jobs are
 * combined into one provider request, and every request the worker sends, including one-by-one
 * retries after a rejection, waits for the configured request and token rate limit.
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
  const limiter = new RateLimiter({
    requestsPerMinute: config.requestsPerMinute,
    tokensPerMinute: config.tokensPerMinute,
  });
  // Aborted as soon as the worker starts closing. glide-mq gives each batch its job signals when it
  // dispatches the batch, so a batch activated after close(true) began holds signals that nothing
  // aborts; this one reaches it too.
  const stopping = new AbortController();
  const context: JobContext = {
    store,
    provider: rateLimited(provider, limiter),
    queue: queues,
    config,
  };

  const embedWorker = new Worker<EmbedJob, null>(
    queueNames.embed,
    async (jobs: Job<EmbedJob, null>[]) => {
      await guarded(queueNames.embed, 'embed', jobs[0]!.attemptsMade, () =>
        embedVersions(
          context,
          jobs.map((job) => job.data),
          // glide-mq sets a signal on every batch job and aborts it when `close(true)` force-closes
          // the worker, which ends a wait for a rate-limit permit.
          AbortSignal.any([stopping.signal, ...jobs.map((job) => job.abortSignal!)]),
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
    },
  );
  const maintenanceWorker = new Worker<SweepJob, null>(
    queueNames.maintenance,
    async (job: Job<SweepJob, null>) => {
      await guarded(queueNames.maintenance, job.name, job.attemptsMade, () =>
        sweepPage(context, sweepJobSchema.parse(job.data)),
      );
      return null;
    },
    { connection, prefix: options.prefix, ...pollTiming, concurrency: 1 },
  );
  embedWorker.on('error', logWorkerError(queueNames.embed));
  maintenanceWorker.on('error', logWorkerError(queueNames.maintenance));

  const schedules = [['sweep', config.sweepIntervalMs]] as const;
  /** Writes each recurring job's schedule; with `onlyMissing`, leaves existing schedules alone. */
  async function writeSchedules(onlyMissing: boolean) {
    for (const [name, every] of schedules) {
      // oxlint-disable-next-line no-await-in-loop -- writes in order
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
    stopping.abort();
    // Force-closing the embed worker aborts its in-flight jobs' signals, which ends their waits for
    // a rate-limit permit and any request in flight. Those jobs are not failed: they stay active and
    // glide-mq's stalled-job recovery replays them, in this or a later worker. The maintenance
    // worker closes gracefully, finishing the sweep page it is on.
    await Promise.all([embedWorker.close(true), maintenanceWorker.close()]);
    await queues.close();
  }
  try {
    await Promise.all([embedWorker.waitUntilReady(), maintenanceWorker.waitUntilReady()]);
    // A Valkey kept from a build with the Batch API still holds its poll schedule.
    await queues.maintenance.removeJobScheduler('batch-poll');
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
