import { randomUUID } from 'node:crypto';
import type { EmbeddingConfig } from './embedding-config.mjs';
import { sweepStart } from './embedding-store.mjs';
import type { EmbeddingInput, EmbeddingStore, LearningVersion } from './embedding-store.mjs';
import { ProviderError } from './embeddings.mjs';
import type { EmbeddingProvider } from './embeddings.mjs';
import { estimateTokens, fitting } from './rate-limiter.mjs';

/** What the jobs need from the queue; the worker supplies the glide-mq producers. */
interface JobQueue {
  enqueueEmbeds(learnings: LearningVersion[]): Promise<void>;
  enqueueSweepPage(run: string, after: string): Promise<void>;
}

export interface JobContext {
  store: EmbeddingStore;
  provider: EmbeddingProvider;
  queue: JobQueue;
  config: Pick<EmbeddingConfig, 'sweepScan' | 'tokensPerMinute'>;
}

/** The text that is embedded; learning_content_hash in the schema hashes the same lines. */
function embeddedText(input: Pick<EmbeddingInput, 'title' | 'description' | 'markdown'>): string {
  return `${input.title}\n${input.description}\n${input.markdown}`;
}

const versionKey = (learning: LearningVersion) => `${learning.id}:${learning.version}`;

/**
 * Embeds the current content of the given learning versions, in as few provider requests as the
 * token budget allows. A job for a version that is no longer current, whose learning is archived,
 * or that already has a current vector from this model (for example one saved before a retried
 * job failed) does nothing. Each request's vectors are saved before the next request is sent, so
 * a later failure never discards paid work. When the provider rejects a request as invalid, its
 * inputs are retried one at a time so a single unembeddable learning is recorded as rejected and
 * does not keep its siblings out of the index. Aborting `signal` stops the run before its next
 * provider request.
 */
export async function embedVersions(
  context: JobContext,
  versions: LearningVersion[],
  signal?: AbortSignal,
): Promise<number> {
  const { store, provider, config } = context;
  const wanted = new Set(versions.map(versionKey));
  const rows = await store.inputs([...new Set(versions.map(({ id }) => id))], provider.model);
  const current = rows.filter((row) => wanted.has(versionKey(row)));
  const write = async (inputs: EmbeddingInput[]) => {
    const vectors = await provider.embed(inputs.map(embeddedText), 30_000, signal);
    return store.putEmbeddings(
      provider.model,
      inputs.map(({ id, version }, index) => ({ id, version, embedding: vectors[index]! })),
    );
  };
  let written = 0;
  const rejected: LearningVersion[] = [];
  const groups = fitting(
    current,
    (input) => estimateTokens([embeddedText(input)]),
    config.tokensPerMinute,
  );
  for (const group of groups) {
    try {
      // oxlint-disable-next-line no-await-in-loop -- each request is saved before the next is sent
      written += await write(group);
      continue;
    } catch (error) {
      if (!(error instanceof ProviderError && error.rejectedInput)) throw error;
    }
    for (const input of group) {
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
  }
  if (rejected.length > 0) await store.rejectVersions(provider.model, rejected);
  return written;
}

/**
 * Reads one page of active learnings and queues an embed job for each stale one; the worker's rate
 * limit paces them. A full page continues the run after its last id.
 */
export async function sweepPage(
  context: JobContext,
  data: { run?: string | undefined; after?: string | null | undefined },
): Promise<{ stale: number }> {
  const { store, provider, queue, config } = context;
  const page = await store.sweepPage(data.after ?? sweepStart, config.sweepScan, provider.model);
  const stale = page.filter((row) => row.stale);
  await queue.enqueueEmbeds(stale);
  if (page.length === config.sweepScan) {
    await queue.enqueueSweepPage(data.run ?? randomUUID(), page.at(-1)!.id);
  }
  return { stale: stale.length };
}
