import { randomUUID } from 'node:crypto';
import type { EmbeddingConfig } from './embedding-config.mjs';
import { sweepStart } from './embedding-store.mjs';
import type { EmbeddingInput, EmbeddingStore, LearningVersion } from './embedding-store.mjs';
import { describeError } from './embeddings.mjs';
import type { EmbeddingProvider } from './embeddings.mjs';

/** What the jobs need from the queue; the worker supplies the glide-mq producers. */
interface JobQueue {
  enqueueEmbeds(learnings: LearningVersion[]): Promise<void>;
  enqueueBatchSubmit(batchId: string): Promise<void>;
  enqueueSweepPage(run: string, after: string): Promise<void>;
}

export interface JobContext {
  store: EmbeddingStore;
  provider: EmbeddingProvider;
  queue: JobQueue;
  config: Pick<EmbeddingConfig, 'sweepScan' | 'batchThreshold'>;
}

const unsubmittedAfterSeconds = 600;
const batchesPerPoll = 20;
const prunePerPoll = 100;

function embeddedText(input: Pick<EmbeddingInput, 'title' | 'markdown'>): string {
  return `${input.title}\n${input.markdown}`;
}

const batchCustomId = (learning: LearningVersion) => `${learning.id}:${learning.version}`;

function parseCustomId(customId: string): LearningVersion | undefined {
  const split = customId.lastIndexOf(':');
  const version = Number(customId.slice(split + 1));
  return split > 0 && Number.isInteger(version)
    ? { id: customId.slice(0, split), version }
    : undefined;
}

/**
 * Embeds the current content of the given learning versions in one provider request. A job for a
 * version that is no longer current, or whose learning is archived, does nothing.
 */
export async function embedVersions(
  context: JobContext,
  versions: LearningVersion[],
): Promise<number> {
  const wanted = new Set(versions.map(batchCustomId));
  const rows = await context.store.inputs([...new Set(versions.map(({ id }) => id))]);
  const current = rows.filter((row) => wanted.has(batchCustomId(row)));
  if (current.length === 0) return 0;
  const vectors = await context.provider.embed(current.map(embeddedText), 30_000);
  return context.store.putEmbeddings(
    context.provider.model,
    current.map(({ id, version }, index) => ({ id, version, embedding: vectors[index]! })),
  );
}

/**
 * Reads one page of active learnings. Stale ones go to per-item jobs, or to one Batch API
 * submission when the page holds a backlog. A full page continues the run after its last id.
 */
export async function sweepPage(
  context: JobContext,
  data: { run?: string | undefined; after?: string | null | undefined },
): Promise<{ stale: number; batched: boolean }> {
  const { store, provider, queue, config } = context;
  const page = await store.sweepPage(data.after ?? sweepStart, config.sweepScan, provider.model);
  const stale = page.filter((row) => row.stale);
  const batched = stale.length >= config.batchThreshold;
  if (batched) {
    await queue.enqueueBatchSubmit(await store.reserveBatch(provider.model, stale));
  } else {
    await queue.enqueueEmbeds(stale);
  }
  if (page.length === config.sweepScan) {
    await queue.enqueueSweepPage(data.run ?? randomUUID(), page.at(-1)!.id);
  }
  return { stale: stale.length, batched };
}

/** Submits a reserved batch to the provider; does nothing if the batch is already submitted. */
export async function submitBatch(context: JobContext, batchId: string): Promise<void> {
  const { store, provider } = context;
  const batch = await store.batch(batchId);
  if (batch?.status !== 'pending') return;
  const inputs = await store.batchInputs(batchId);
  if (inputs.length === 0) {
    // Every reserved version changed or was archived; the sweep finds the current ones.
    await store.resolveBatch(batchId, 'failed');
    return;
  }
  const providerBatchId = await provider.submitBatch(
    inputs.map((input) => ({ customId: batchCustomId(input), text: embeddedText(input) })),
  );
  if (!(await store.markSubmitted(batchId, providerBatchId))) {
    // A concurrent run submitted first; this provider batch is an orphan that costs one batch.
    console.error('Agent Learnings embedding batch submitted twice', { batchId, providerBatchId });
  }
}

/**
 * Collects finished batches, writes their embeddings guarded by version, requeues failed batches,
 * resubmits batches that never reached the provider, and prunes old batch rows.
 */
export async function pollBatches(context: JobContext): Promise<void> {
  const { store, provider, queue } = context;
  for (const id of await store.unsubmittedBatches(batchesPerPoll, unsubmittedAfterSeconds)) {
    // oxlint-disable-next-line no-await-in-loop -- bounded by batchesPerPoll
    await queue.enqueueBatchSubmit(id);
  }
  for (const batch of await store.dueBatches(batchesPerPoll)) {
    try {
      // oxlint-disable-next-line no-await-in-loop -- one provider request at a time, bounded by batchesPerPoll
      const outcome = await provider.getBatch(batch.providerBatchId);
      if (outcome.state === 'pending') {
        // oxlint-disable-next-line no-await-in-loop -- see above
        await store.touchBatch(batch.id);
      } else if (outcome.state === 'failed') {
        // oxlint-disable-next-line no-await-in-loop -- see above
        const released = await store.resolveBatch(batch.id, 'failed');
        // oxlint-disable-next-line no-await-in-loop -- see above
        await queue.enqueueEmbeds(released);
        console.error('Agent Learnings embedding batch did not complete', {
          batchId: batch.id,
          reason: outcome.reason,
          requeued: released.length,
        });
      } else {
        const results = outcome.results.flatMap((result) => {
          const learning = parseCustomId(result.customId);
          return learning ? [{ ...learning, embedding: result.embedding }] : [];
        });
        // oxlint-disable-next-line no-await-in-loop -- see above
        const written = await store.putEmbeddings(batch.model, results);
        // oxlint-disable-next-line no-await-in-loop -- see above
        await store.resolveBatch(batch.id, 'completed');
        console.info('Agent Learnings embedding batch completed', {
          batchId: batch.id,
          written,
          failedLines: outcome.failedLines,
        });
      }
    } catch (error) {
      console.error('Agent Learnings embedding batch check failed', {
        batchId: batch.id,
        ...describeError(error),
      });
      // oxlint-disable-next-line no-await-in-loop -- move the batch behind the rest
      await store.touchBatch(batch.id);
    }
  }
  await store.pruneBatches(prunePerPoll);
}
