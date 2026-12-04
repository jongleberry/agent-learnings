import { randomUUID } from 'node:crypto';
import type { EmbeddingConfig } from './embedding-config.mjs';
import { sweepStart } from './embedding-store.mjs';
import type { EmbeddingInput, EmbeddingStore, LearningVersion } from './embedding-store.mjs';
import { ProviderError } from './embeddings.mjs';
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
  config: Pick<EmbeddingConfig, 'sweepScan' | 'batchThreshold' | 'batchApi'>;
}

export function embeddedText(input: Pick<EmbeddingInput, 'title' | 'markdown'>): string {
  return `${input.title}\n${input.markdown}`;
}

export const batchCustomId = (learning: LearningVersion) => `${learning.id}:${learning.version}`;

export function parseCustomId(customId: string): LearningVersion | undefined {
  const split = customId.lastIndexOf(':');
  const version = Number(customId.slice(split + 1));
  return split > 0 && Number.isInteger(version)
    ? { id: customId.slice(0, split), version }
    : undefined;
}

/**
 * Embeds the current content of the given learning versions in one provider request. A job for a
 * version that is no longer current, or whose learning is archived, does nothing. When the
 * provider rejects the request as invalid, the inputs are retried one at a time so a single
 * unembeddable learning is recorded as rejected and does not keep its siblings out of the index.
 */
export async function embedVersions(
  context: JobContext,
  versions: LearningVersion[],
): Promise<number> {
  const { store, provider } = context;
  const wanted = new Set(versions.map(batchCustomId));
  const rows = await store.inputs([...new Set(versions.map(({ id }) => id))]);
  const current = rows.filter((row) => wanted.has(batchCustomId(row)));
  if (current.length === 0) return 0;
  const write = async (inputs: EmbeddingInput[]) => {
    const vectors = await provider.embed(inputs.map(embeddedText), 30_000);
    return store.putEmbeddings(
      provider.model,
      inputs.map(({ id, version }, index) => ({ id, version, embedding: vectors[index]! })),
    );
  };
  try {
    return await write(current);
  } catch (error) {
    if (!(error instanceof ProviderError && error.rejectedInput)) throw error;
  }
  let written = 0;
  const rejected: LearningVersion[] = [];
  for (const input of current) {
    try {
      // oxlint-disable-next-line no-await-in-loop -- one request per input, only after a rejection
      written += await write([input]);
    } catch (error) {
      if (!(error instanceof ProviderError && error.rejectedInput)) throw error;
      rejected.push({ id: input.id, version: input.version });
      // Without this, the only trace of why a learning is missing from semantic search is in PostgreSQL.
      console.error('Agent Learnings embedding rejected for good', {
        model: provider.model,
        id: input.id,
        version: input.version,
      });
    }
  }
  await store.rejectVersions(provider.model, rejected);
  return written;
}

/**
 * Reads one page of active learnings. Stale ones go to per-item jobs, or to one Batch API
 * submission when the page holds a backlog and the Batch API is enabled. A full page continues the run after its last id.
 */
export async function sweepPage(
  context: JobContext,
  data: { run?: string | undefined; after?: string | null | undefined },
): Promise<{ stale: number; batched: boolean }> {
  const { store, provider, queue, config } = context;
  const page = await store.sweepPage(data.after ?? sweepStart, config.sweepScan, provider.model);
  const stale = page.filter((row) => row.stale);
  const batched = config.batchApi && stale.length >= config.batchThreshold;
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
