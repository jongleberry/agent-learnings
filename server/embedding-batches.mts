import { batchCustomId, embeddedText, parseCustomId } from './embedding-jobs.mjs';
import type { JobContext } from './embedding-jobs.mjs';
import type { DueBatch, LearningVersion, StoredEmbedding } from './embedding-store.mjs';
import { describeError } from './embeddings.mjs';

const unsubmittedAfterSeconds = 600;
const batchesPerPoll = 20;
const prunePerPoll = 100;
// Vectors written to PostgreSQL per statement while a result file streams in.
const writeChunk = 100;

/**
 * Submits a reserved batch to the provider; does nothing if the batch is already submitted. A batch
 * reserved under another model is released unsent, so the sweep reserves it again under this one.
 * With the Batch API turned off, the batch is released unsent and its versions are embedded directly.
 */
export async function submitBatch(context: JobContext, batchId: string): Promise<void> {
  const { store, provider, queue, config } = context;
  const batch = await store.batch(batchId);
  if (batch?.status !== 'pending') return;
  if (!config.batchApi) {
    // Reserved while the Batch API was on: no learning text goes to OpenAI Files once it is off.
    // The versions go back to direct embedding; batches already at the provider are still collected.
    await queue.enqueueEmbeds(await store.resolveBatch(batchId, 'failed'));
    return;
  }
  const inputs = batch.model === provider.model ? await store.batchInputs(batchId) : [];
  if (inputs.length === 0) {
    // The model changed, or every reserved version changed or was archived; the sweep finds the current ones.
    await store.resolveBatch(batchId, 'failed');
    return;
  }
  // The batch id is the submission key: if an earlier attempt was accepted but not recorded, the
  // provider returns that batch instead of creating a second billable one.
  const providerBatchId = await provider.submitBatch(
    inputs.map((input) => ({ customId: batchCustomId(input), text: embeddedText(input) })),
    batchId,
  );
  if (!(await store.markSubmitted(batchId, providerBatchId))) {
    // A concurrent run submitted first; both runs name the same provider batch.
    console.error('Agent Learnings embedding batch submitted twice', { batchId, providerBatchId });
  }
}

/**
 * Streams every output and error line of a finished batch into PostgreSQL in bounded chunks, then
 * accounts for each reserved version: written, rejected for good, or failed for now or missing, in
 * which case it returns to the sweep. The batch resolves only after collection succeeds, as
 * `completed` when every version got a vector and `partial` otherwise.
 */
async function collect(
  context: JobContext,
  batch: DueBatch,
  files: (string | undefined)[],
): Promise<void> {
  const { store, provider, queue } = context;
  const succeeded = new Set<string>();
  const permanent = new Set<string>();
  const pending: StoredEmbedding[] = [];
  const rejected: LearningVersion[] = [];
  let written = 0;
  const flush = async () => {
    written += await store.putEmbeddings(batch.model, pending.splice(0));
    await store.rejectVersions(batch.model, rejected.splice(0));
  };
  for (const fileId of files) {
    if (!fileId) continue;
    // oxlint-disable-next-line no-await-in-loop -- files stream one at a time
    for await (const line of provider.readBatchFile(fileId)) {
      const learning = parseCustomId(line.customId);
      if (!learning) continue;
      if ('embedding' in line) {
        succeeded.add(line.customId);
        pending.push({ ...learning, embedding: line.embedding });
      } else if (line.permanent) {
        permanent.add(line.customId);
        rejected.push(learning);
      }
      if (pending.length + rejected.length >= writeChunk) {
        // oxlint-disable-next-line no-await-in-loop -- bounded chunks keep memory flat
        await flush();
      }
    }
  }
  await flush();
  const reserved = await store.batchReservations(batch.id);
  const retry = reserved.filter((learning) => {
    const key = batchCustomId(learning);
    return !succeeded.has(key) && !permanent.has(key);
  });
  const full = retry.length === 0 && permanent.size === 0;
  await store.resolveBatch(batch.id, full ? 'completed' : 'partial');
  await queue.enqueueEmbeds(retry);
  const counts = {
    batchId: batch.id,
    reserved: reserved.length,
    written,
    rejected: permanent.size,
  };
  if (full) console.info('Agent Learnings embedding batch completed', counts);
  else
    console.error('Agent Learnings embedding batch completed partially', {
      ...counts,
      retried: retry.length,
    });
}

/** Ends a batch that will not produce results and returns its versions to the sweep and the queue. */
async function release(context: JobContext, batch: DueBatch, reason: string): Promise<void> {
  const released = await context.store.resolveBatch(batch.id, 'failed');
  await context.queue.enqueueEmbeds(released);
  console.error('Agent Learnings embedding batch did not complete', {
    batchId: batch.id,
    reason,
    requeued: released.length,
  });
}

/** A batch unfinished 25 hours after submission is cancelled at the provider and released. */
async function expire(context: JobContext, batch: DueBatch): Promise<void> {
  await context.provider.cancelBatch(batch.providerBatchId).catch((error: unknown) => {
    console.error('Agent Learnings embedding batch cancel failed', {
      batchId: batch.id,
      ...describeError(error),
    });
  });
  await release(context, batch, 'overdue');
}

async function checkBatch(context: JobContext, batch: DueBatch): Promise<void> {
  const outcome = await context.provider.getBatch(batch.providerBatchId);
  if (outcome.state === 'failed') await release(context, batch, outcome.reason);
  else if (outcome.state === 'completed') {
    await collect(context, batch, [outcome.outputFileId, outcome.errorFileId]);
  } else if (batch.overdue) await expire(context, batch);
  else await context.store.touchBatch(batch.id);
}

/**
 * Collects finished batches, writes their embeddings guarded by version, requeues failed batches,
 * resubmits batches that never reached the provider, and prunes old batch rows.
 */
export async function pollBatches(context: JobContext): Promise<void> {
  const { store, queue } = context;
  for (const id of await store.unsubmittedBatches(batchesPerPoll, unsubmittedAfterSeconds)) {
    // oxlint-disable-next-line no-await-in-loop -- bounded by batchesPerPoll
    await queue.enqueueBatchSubmit(id);
  }
  for (const batch of await store.dueBatches(batchesPerPoll)) {
    try {
      // oxlint-disable-next-line no-await-in-loop -- one provider request at a time, bounded by batchesPerPoll
      await checkBatch(context, batch);
    } catch (error) {
      console.error('Agent Learnings embedding batch check failed', {
        batchId: batch.id,
        ...describeError(error),
      });
      // A batch that can never be read must not stay reserved: past its deadline it is released.
      // oxlint-disable-next-line no-await-in-loop -- see above
      await (batch.overdue ? expire(context, batch) : store.touchBatch(batch.id));
    }
  }
  await store.pruneBatches(prunePerPoll);
}
