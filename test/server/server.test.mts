import { EventEmitter } from 'node:events';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import type { createApi } from '../../server/api.mjs';
import type { startEmbeddingWorker } from '../../server/embedding-worker.mjs';

const mocks = vi.hoisted(() => ({
  serve: vi.fn(),
  migrate: vi.fn(),
  provision: vi.fn(),
  createApi: vi.fn<(...args: Parameters<typeof createApi>) => unknown>(),
  enqueueEmbeds: vi.fn(),
  closeQueues: vi.fn(),
  closeWorker: vi.fn(),
  startWorker: vi.fn<(...args: Parameters<typeof startEmbeddingWorker>) => Promise<unknown>>(),
  end: vi.fn(),
}));

vi.mock('../../server/api.mjs', () => ({ createApi: mocks.createApi }));
vi.mock('../../server/embedding-queues.mjs', async (original) => ({
  ...(await original<typeof import('../../server/embedding-queues.mjs')>()),
  EmbeddingQueues: class {
    enqueueEmbeds = mocks.enqueueEmbeds;
    close = mocks.closeQueues;
  },
}));
vi.mock('../../server/embedding-worker.mjs', () => ({ startEmbeddingWorker: mocks.startWorker }));

vi.mock('@hono/node-server', async (original) => ({
  ...(await original<typeof import('@hono/node-server')>()),
  serve: mocks.serve,
}));
vi.mock('pg', async (original) => {
  const actual = await original<typeof import('pg')>();
  class TestPool extends actual.Pool {
    override end = mocks.end;
  }
  return { ...actual, Pool: TestPool };
});
vi.mock('../../server/store.mjs', async (original) => {
  const actual = await original<typeof import('../../server/store.mjs')>();
  class TestStore extends actual.Store {
    override migrate = mocks.migrate;
    override provision = mocks.provision;
  }
  return { ...actual, Store: TestStore };
});

const originalArgv = process.argv;
const originalExitCode = process.exitCode;
let server: EventEmitter & { [Symbol.asyncDispose]: ReturnType<typeof vi.fn> };
let output: PromiseWithResolvers<string>;
let reported: PromiseWithResolvers<unknown>;

async function boot(...args: string[]) {
  process.argv = [...originalArgv.slice(0, 2), ...args];
  await import('../../server/server.mjs');
}

beforeEach(() => {
  vi.resetModules();
  vi.resetAllMocks();
  vi.stubEnv('DATABASE_URL', 'postgresql://localhost/voucha_tmp_agent_learnings_test');
  vi.stubEnv('OPENAI_API_KEY', undefined);
  vi.stubEnv('GEMINI_API_KEY', undefined);
  vi.stubEnv('EMBEDDING_PROVIDER', undefined);
  vi.stubEnv('EMBEDDING_MODEL', undefined);
  vi.stubEnv('EMBEDDING_REQUEST_SIZE', undefined);
  vi.stubEnv('VALKEY_URL', undefined);
  vi.stubEnv('HOST', undefined);
  vi.stubEnv('PORT', undefined);
  output = Promise.withResolvers<string>();
  reported = Promise.withResolvers<unknown>();
  vi.spyOn(process.stdout, 'write').mockImplementation((data) => {
    output.resolve(String(data));
    return true;
  });
  vi.spyOn(console, 'error').mockImplementation((message: unknown, detail: unknown) => {
    if (message === 'Agent Learnings server failed') reported.resolve(detail);
  });
  server = Object.assign(new EventEmitter(), {
    [Symbol.asyncDispose]: vi.fn().mockResolvedValue(undefined),
  });
  mocks.serve.mockImplementation((_options: unknown, callback: () => void) => {
    callback();
    return server;
  });
  mocks.migrate.mockResolvedValue(undefined);
  mocks.provision.mockResolvedValue(undefined);
  mocks.createApi.mockReturnValue({ fetch: vi.fn() });
  mocks.enqueueEmbeds.mockResolvedValue(undefined);
  mocks.closeQueues.mockResolvedValue(undefined);
  mocks.closeWorker.mockResolvedValue(undefined);
  mocks.startWorker.mockResolvedValue({ close: mocks.closeWorker });
  mocks.end.mockResolvedValue(undefined);
});

afterEach(() => {
  process.argv = originalArgv;
  process.exitCode = originalExitCode;
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it('migrates and closes the database without serving HTTP', async () => {
  await boot('migrate');
  expect(mocks.migrate).toHaveBeenCalledOnce();
  expect(mocks.end).toHaveBeenCalledOnce();
  expect(mocks.serve).not.toHaveBeenCalled();
});

it('prints the newly-provisioned machine token once', async () => {
  await boot('token', 'codex-machine');
  const token = (await output.promise).trim();
  expect(token).toMatch(/^[\w-]{43}$/);
  expect(mocks.provision).toHaveBeenCalledWith('codex-machine', token);
  expect(mocks.end).toHaveBeenCalledOnce();
});

it('serves without indexing when VALKEY_URL is not set', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  await boot();
  await output.promise;
  expect(mocks.createApi.mock.calls[0]![1]).toEqual({
    embed: undefined,
    enqueueEmbed: undefined,
    limits: { title: 100, description: 500 },
  });
  expect(log).toHaveBeenCalledWith(expect.stringContaining('indexing is off'));
  process.emit('SIGTERM');
  await vi.waitFor(() => expect(mocks.end).toHaveBeenCalledOnce());
});

it('queues embeddings and embeds queries when Valkey and OpenAI are configured', async () => {
  vi.stubEnv('VALKEY_URL', 'redis://valkey.test:6380');
  vi.stubEnv('OPENAI_API_KEY', 'fixture-key');
  vi.stubEnv('LEARNING_TITLE_MAX_CHARACTERS', '80');
  vi.stubEnv('LEARNING_DESCRIPTION_MAX_CHARACTERS', '1000');
  await boot();
  await output.promise;
  const options = mocks.createApi.mock.calls[0]![1]!;
  expect(options.limits).toEqual({ title: 80, description: 1000 });
  await options.enqueueEmbed!({ id: 'learning-id', version: 3 });
  expect(mocks.enqueueEmbeds).toHaveBeenCalledWith([{ id: 'learning-id', version: 3 }]);
  expect(options.embed).toBeTypeOf('function');
  process.emit('SIGTERM');
  await vi.waitFor(() => expect(mocks.end).toHaveBeenCalledOnce());
  expect(mocks.closeQueues).toHaveBeenCalledOnce();
});

it('rejects an invalid VALKEY_URL before opening anything', async () => {
  vi.stubEnv('VALKEY_URL', 'http://valkey.test');
  await boot('migrate');
  expect(await reported.promise).toMatchObject([{ path: ['VALKEY_URL'] }]);
  expect(mocks.migrate).not.toHaveBeenCalled();
});

it('refuses to run the worker without OpenAI and Valkey settings', async () => {
  await boot('worker');
  expect(await reported.promise).toBe('Set OPENAI_API_KEY and VALKEY_URL to run the worker');
  expect(mocks.end).toHaveBeenCalledOnce();
  expect(mocks.startWorker).not.toHaveBeenCalled();
});

it('runs the embedding worker until a signal and then closes it and the pool', async () => {
  vi.stubEnv('VALKEY_URL', 'rediss://user:p%40ss@valkey.test');
  vi.stubEnv('OPENAI_API_KEY', 'fixture-key');
  vi.stubEnv('EMBEDDING_MODEL', 'test-model');
  await boot('worker');
  expect(await output.promise).toMatch(/worker running/);
  const options = mocks.startWorker.mock.calls[0]![0];
  expect(options.connection).toEqual({
    addresses: [{ host: 'valkey.test', port: 6379 }],
    useTLS: true,
    credentials: { username: 'user', password: 'p@ss' },
  });
  expect(options.config.model).toBe('test-model');
  expect(options.provider.model).toBe('test-model');
  expect(mocks.end).not.toHaveBeenCalled();
  process.emit('SIGINT');
  await vi.waitFor(() => expect(mocks.end).toHaveBeenCalledOnce());
  expect(mocks.closeWorker).toHaveBeenCalledOnce();
});

it('runs the worker on Gemini when EMBEDDING_PROVIDER is gemini', async () => {
  vi.stubEnv('VALKEY_URL', 'redis://valkey.test');
  vi.stubEnv('EMBEDDING_PROVIDER', 'gemini');
  vi.stubEnv('GEMINI_API_KEY', 'fixture-key');
  // Copied as Gemini lists it: the prefix is dropped, so the sweep compares the same name.
  vi.stubEnv('EMBEDDING_MODEL', 'models/gemini-embedding-001');
  await boot('worker');
  expect(await output.promise).toMatch(/worker running/);
  const options = mocks.startWorker.mock.calls[0]![0];
  expect(options.config.provider).toBe('gemini');
  expect(options.config.model).toBe('gemini-embedding-001');
  expect(options.provider.model).toBe('gemini-embedding-001');
  process.emit('SIGINT');
  await vi.waitFor(() => expect(mocks.end).toHaveBeenCalledOnce());
});

it('embeds with gemini-embedding-2 on Gemini unless EMBEDDING_MODEL names another', async () => {
  vi.stubEnv('VALKEY_URL', 'redis://valkey.test');
  vi.stubEnv('EMBEDDING_PROVIDER', 'gemini');
  vi.stubEnv('GEMINI_API_KEY', 'fixture-key');
  await boot('worker');
  expect(await output.promise).toMatch(/worker running/);
  expect(mocks.startWorker.mock.calls[0]![0].provider.model).toBe('gemini-embedding-2');
  process.emit('SIGINT');
  await vi.waitFor(() => expect(mocks.end).toHaveBeenCalledOnce());
});

it('names the Gemini key when the worker runs on Gemini without it', async () => {
  vi.stubEnv('VALKEY_URL', 'redis://valkey.test');
  vi.stubEnv('EMBEDDING_PROVIDER', 'gemini');
  vi.stubEnv('OPENAI_API_KEY', 'fixture-key');
  await boot('worker');
  expect(await reported.promise).toBe('Set GEMINI_API_KEY and VALKEY_URL to run the worker');
  expect(mocks.startWorker).not.toHaveBeenCalled();
});

it('embeds queries on the API with Gemini, and with no OpenAI key needed', async () => {
  vi.stubEnv('EMBEDDING_PROVIDER', 'gemini');
  vi.stubEnv('GEMINI_API_KEY', 'fixture-key');
  await boot();
  await output.promise;
  expect(mocks.createApi.mock.calls[0]![1]!.embed).toBeTypeOf('function');
  process.emit('SIGTERM');
  await vi.waitFor(() => expect(mocks.end).toHaveBeenCalledOnce());
});

it('refuses a Gemini request size over its batch limit', async () => {
  vi.stubEnv('EMBEDDING_PROVIDER', 'gemini');
  vi.stubEnv('EMBEDDING_REQUEST_SIZE', '101');
  await boot('migrate');
  expect(await reported.promise).toMatchObject([{ path: ['EMBEDDING_REQUEST_SIZE'] }]);
  expect(mocks.migrate).not.toHaveBeenCalled();
});

it('releases the pool and fails the process when the worker cannot start', async () => {
  vi.stubEnv('VALKEY_URL', 'redis://valkey.test');
  vi.stubEnv('OPENAI_API_KEY', 'fixture-key');
  mocks.startWorker.mockRejectedValue(new Error('scheduler unavailable'));
  await boot('worker');
  expect(await reported.promise).toBe('scheduler unavailable');
  expect(mocks.end).toHaveBeenCalledOnce();
  expect(process.exitCode).toBe(1);
  expect(await Promise.race([output.promise, Promise.resolve('not running')])).not.toMatch(
    /worker running/,
  );
});

it('reports invalid invocations without exposing configuration values', async () => {
  await boot('not-a-command');
  expect(await reported.promise).toMatchObject([{ path: [] }]);
  expect(mocks.serve).not.toHaveBeenCalled();
});

it('serves on loopback and closes HTTP and PostgreSQL on shutdown', async () => {
  const ended = Promise.withResolvers<void>();
  mocks.end.mockImplementation(() => {
    ended.resolve();
    return ended.promise;
  });
  await boot();
  expect(await output.promise).toMatch(/listening/);
  expect(mocks.serve).toHaveBeenCalledWith(
    {
      fetch: expect.any(Function),
      hostname: '127.0.0.1',
      port: 8787,
    },
    expect.any(Function),
  );
  const disposed = Promise.withResolvers<void>();
  server[Symbol.asyncDispose].mockReturnValue(disposed.promise);
  process.emit('SIGTERM');
  await new Promise((resolve) => setImmediate(resolve));
  expect(server[Symbol.asyncDispose]).toHaveBeenCalledOnce();
  expect(mocks.end).not.toHaveBeenCalled();
  disposed.resolve();
  await ended.promise;
  expect(mocks.end).toHaveBeenCalledOnce();
});

it('reports server errors and releases the database', async () => {
  await boot();
  server.emit('error', new Error('address unavailable'));
  expect(await reported.promise).toBe('address unavailable');
  await vi.waitFor(() => expect(mocks.end).toHaveBeenCalledOnce());
});

it('reports non-error failures without printing arbitrary values', async () => {
  mocks.migrate.mockRejectedValue('test-only rejection value');
  await boot('migrate');
  expect(await reported.promise).toBe('Unknown error');
  expect(mocks.end).toHaveBeenCalledOnce();
});
