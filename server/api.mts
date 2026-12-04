import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { HTTPException } from 'hono/http-exception';
import { z } from 'zod';
import {
  archiveSchema,
  idSchema,
  learningInputSchema,
  linkSchema,
  searchSchema,
  updateSchema,
} from '../shared/contracts.mjs';
import type { Learning } from '../shared/contracts.mjs';
import { parseBody, requireLearning } from './api-support.mjs';
import type { ApiEnv } from './api-support.mjs';
import { describeError, tryEmbed } from './embeddings.mjs';
import type { Embed } from './embeddings.mjs';
import type { Store } from './store.mjs';

type Persistence = Pick<
  Store,
  | 'authenticate'
  | 'create'
  | 'get'
  | 'history'
  | 'update'
  | 'archive'
  | 'link'
  | 'search'
  | 'recordUsage'
>;

export interface ApiOptions {
  /** Embeds a search query; without it, semantic search is unavailable. */
  embed?: Embed | undefined;
  /** Queues the embedding of one saved learning version; without it, nothing is indexed. */
  enqueueEmbed?: ((learning: { id: string; version: number }) => Promise<void>) | undefined;
}

/**
 * A saved title as plain search words: each word is quoted, so `-force` or `or` in a title is a
 * word to match, not a web-search operator. Explicit searches keep the operators.
 */
export function plainWords(text: string): string {
  return (text.match(/[\p{L}\p{N}_]+/gu) ?? []).map((word) => `"${word}"`).join(' ');
}

export function createApi(store: Persistence, { embed, enqueueEmbed }: ApiOptions = {}) {
  /**
   * Hands the saved version to the embedding worker. The write is already committed, so a queue
   * failure is logged and left to the worker's sweep instead of failing the request.
   */
  async function requestIndexing(learning: Learning) {
    try {
      await enqueueEmbed?.({ id: learning.id, version: learning.version });
    } catch (error) {
      console.error('Agent Learnings could not queue an embedding', {
        id: learning.id,
        version: learning.version,
        ...describeError(error),
      });
    }
  }

  /**
   * Counts the learnings a request returned, in one statement. The read is already served, so a
   * counting failure is logged instead of failing it.
   */
  async function recordUsage(kind: 'search' | 'read', learnings: Learning[]) {
    if (learnings.length === 0) return;
    try {
      await store.recordUsage(
        kind,
        learnings.map(({ id }) => id),
      );
    } catch (error) {
      console.error('Agent Learnings could not record usage', { kind, ...describeError(error) });
    }
  }

  const app = new Hono<ApiEnv>();
  app.onError((error, context) => {
    if (error instanceof HTTPException) return context.json({ error: error.message }, error.status);
    if (error instanceof z.ZodError) {
      return context.json(
        {
          error: 'Invalid request',
          issues: error.issues.map(({ path, message }) => ({ path, message })),
        },
        400,
      );
    }
    console.error('Agent Learnings request failed', { name: error.name });
    return context.json({ error: 'Internal error' }, 500);
  });
  app.notFound((context) => context.json({ error: 'Route not found' }, 404));

  app.get('/health', (context) => context.json({ status: 'ok' }));
  app.use('/v1/*', async (context, next) => {
    const token = /^Bearer ([a-z\d_-]{20,256})$/i.exec(
      context.req.header('authorization') ?? '',
    )?.[1];
    const machine = token && (await store.authenticate(token));
    if (!machine) return context.json({ error: 'Unauthorized' }, 401);
    context.set('machine', machine);
    await next();
    return context.res;
  });
  app.use(
    '/v1/*',
    bodyLimit({
      maxSize: 128 * 1024,
      onError: (context) => context.json({ error: 'Request body too large' }, 413),
    }),
  );

  app.post('/v1/learnings', async (context) => {
    const input = await parseBody(context, learningInputSchema);
    const learning = await store.create(input, context.get('machine'));
    await requestIndexing(learning);
    try {
      // Suggestions are keyword-only: the request path never waits on an embedding. The worker
      // embeds the saved version asynchronously; search is the only synchronous embedding call.
      const similar = await store.search({
        repository: learning.repository,
        query: plainWords(learning.title),
        mode: 'text',
        limit: 5,
        excludeId: learning.id,
      });
      return context.json(
        { learning, similar, similarity: 'keyword-only', indexing: 'pending' },
        201,
      );
    } catch {
      // Creation already committed. A suggestion failure must not invite a duplicate on retry.
      return context.json(
        { learning, similar: [], similarity: 'unavailable', indexing: 'pending' },
        201,
      );
    }
  });
  app.get('/v1/learnings/:id', async (context) => {
    const learning = requireLearning(await store.get(idSchema.parse(context.req.param('id'))));
    await recordUsage('read', [learning]);
    return context.json(learning);
  });
  app.get('/v1/learnings/:id/history', async (context) => {
    const revisions = await store.history(idSchema.parse(context.req.param('id')));
    if (!revisions.length) throw new HTTPException(404, { message: 'Learning not found' });
    return context.json(revisions);
  });
  app.patch('/v1/learnings/:id', async (context) => {
    const id = idSchema.parse(context.req.param('id'));
    const { version, note, ...input } = await parseBody(context, updateSchema);
    const learning = await store.update(id, version, input, note, context.get('machine'));
    if (!learning)
      throw new HTTPException(409, {
        message: 'Learning is missing, archived, or its revision changed',
      });
    await requestIndexing(learning);
    return context.json({ ...learning, indexing: 'pending' });
  });
  app.post('/v1/learnings/:id/archive', async (context) => {
    const id = idSchema.parse(context.req.param('id'));
    const { version, note, source, relatedId } = await parseBody(context, archiveSchema);
    if (id === relatedId)
      throw new HTTPException(400, { message: 'Cannot link a learning to itself' });
    const learning = await store.archive(
      id,
      version,
      note,
      source,
      context.get('machine'),
      relatedId,
    );
    if (!learning)
      throw new HTTPException(409, {
        message: 'Learning, revision, or related learning is unavailable',
      });
    return context.json(learning);
  });
  app.post('/v1/learnings/:id/links', async (context) => {
    const id = idSchema.parse(context.req.param('id'));
    const { targetId, reason, source } = await parseBody(context, linkSchema);
    if (id === targetId)
      throw new HTTPException(400, { message: 'Cannot link a learning to itself' });
    const linked = await store.link(id, targetId, reason, source, context.get('machine'));
    if (!linked) throw new HTTPException(404, { message: 'Learning or target not found' });
    return context.json({ linked }, 201);
  });
  app.post('/v1/search', async (context) => {
    const input = await parseBody(context, searchSchema);
    if (input.mode === 'path' || input.mode === 'text') {
      const results = await store.search(input);
      await recordUsage('search', results);
      return context.json({ results, mode: input.mode });
    }
    const query = await tryEmbed(embed, input.query!);
    if (!query && input.mode === 'semantic') {
      throw new HTTPException(503, { message: 'Semantic search is unavailable' });
    }
    const mode = query ? input.mode : 'text';
    const results = await store.search({ ...input, mode }, query);
    await recordUsage('search', results);
    return context.json({ results, mode }, 200);
  });
  return app;
}
