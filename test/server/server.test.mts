import { EventEmitter } from 'node:events';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  serve: vi.fn(),
  migrate: vi.fn(),
  provision: vi.fn(),
  pendingEmbeddings: vi.fn(),
  putEmbedding: vi.fn(),
  end: vi.fn(),
}));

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
    override pendingEmbeddings = mocks.pendingEmbeddings;
    override putEmbedding = mocks.putEmbedding;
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
  vi.stubEnv('HOST', undefined);
  vi.stubEnv('PORT', undefined);
  output = Promise.withResolvers<string>();
  reported = Promise.withResolvers<unknown>();
  vi.spyOn(process.stdout, 'write').mockImplementation((data) => {
    output.resolve(String(data));
    return true;
  });
  vi.spyOn(console, 'error').mockImplementation((_message, detail: unknown) =>
    reported.resolve(detail),
  );
  server = Object.assign(new EventEmitter(), {
    [Symbol.asyncDispose]: vi.fn().mockResolvedValue(undefined),
  });
  mocks.serve.mockImplementation((_options: unknown, callback: () => void) => {
    callback();
    return server;
  });
  mocks.migrate.mockResolvedValue(undefined);
  mocks.provision.mockResolvedValue(undefined);
  mocks.pendingEmbeddings.mockResolvedValue([]);
  mocks.putEmbedding.mockResolvedValue(undefined);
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

it('recovers pending embeddings for the current version in a bounded batch', async () => {
  vi.stubEnv('OPENAI_API_KEY', 'fixture-key');
  const embedding = Array.from({ length: 1536 }, () => 1);
  const fetch = vi.fn().mockResolvedValue(Response.json({ data: [{ embedding }] }));
  vi.stubGlobal('fetch', fetch);
  mocks.pendingEmbeddings.mockResolvedValue([
    { id: 'learning-id', version: 2, title: 'Title', markdown: 'Body' },
  ]);
  await boot('reindex');
  expect(JSON.parse(await output.promise)).toEqual({ inspected: 1 });
  expect(mocks.pendingEmbeddings).toHaveBeenCalledWith(50);
  expect(mocks.putEmbedding).toHaveBeenCalledWith('learning-id', 2, embedding);
  expect(mocks.end).toHaveBeenCalledOnce();
});

it('reports invalid configuration and closes the pool if an admin operation fails', async () => {
  await boot('reindex');
  expect(await reported.promise).toBe('Set OPENAI_API_KEY to reindex');
  expect(mocks.end).toHaveBeenCalledOnce();
  expect(process.exitCode).toBe(1);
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
  expect(mocks.end).toHaveBeenCalledOnce();
});

it('reports non-error failures without printing arbitrary values', async () => {
  mocks.migrate.mockRejectedValue('test-only rejection value');
  await boot('migrate');
  expect(await reported.promise).toBe('Unknown error');
  expect(mocks.end).toHaveBeenCalledOnce();
});
