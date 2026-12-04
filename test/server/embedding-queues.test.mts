import { randomUUID } from 'node:crypto';
import { afterEach, expect, it } from 'vitest';
import { EmbeddingQueues, connectionFromUrl } from '../../server/embedding-queues.mjs';

const valkeyUrl = process.env.TEST_VALKEY_URL;
if (!valkeyUrl) throw new Error('Set TEST_VALKEY_URL to a Valkey 7 or newer test server');

const opened: EmbeddingQueues[] = [];

function open(prefix: string) {
  const queues = new EmbeddingQueues(connectionFromUrl(valkeyUrl!), prefix);
  opened.push(queues);
  return queues;
}

afterEach(async () => {
  await Promise.all(opened.splice(0).map((queues) => queues.close()));
});

it('reads host, port, TLS, and credentials from a Valkey URL', () => {
  expect(connectionFromUrl('redis://valkey.test')).toEqual({
    addresses: [{ host: 'valkey.test', port: 6379 }],
    useTLS: false,
  });
  expect(connectionFromUrl('valkey://valkey.test:7000')).toMatchObject({
    addresses: [{ host: 'valkey.test', port: 7000 }],
  });
  expect(connectionFromUrl('valkeys://:secret@valkey.test')).toEqual({
    addresses: [{ host: 'valkey.test', port: 6379 }],
    useTLS: true,
    credentials: { password: 'secret' },
  });
  expect(connectionFromUrl('rediss://svc:p%40ss@valkey.test')).toMatchObject({
    useTLS: true,
    credentials: { username: 'svc', password: 'p@ss' },
  });
});

it('refuses a Valkey URL that selects a database other than 0', () => {
  expect(connectionFromUrl('redis://valkey.test/0')).toMatchObject({ useTLS: false });
  expect(() => connectionFromUrl('redis://valkey.test/2')).toThrow('database');
});

it('gives each learning version one embed job and drops a repeated enqueue', async () => {
  const queues = open(`test-${randomUUID()}`);
  const learning = { id: randomUUID(), version: 1 };
  await queues.enqueueEmbeds([]);
  await queues.enqueueEmbeds([learning, learning]);
  await queues.enqueueEmbeds([learning, { ...learning, version: 2 }]);

  const first = await queues.embed.getJob(`embed-${learning.id}-v1`);
  const second = await queues.embed.getJob(`embed-${learning.id}-v2`);
  expect(first?.data).toEqual(learning);
  expect(second?.data).toEqual({ ...learning, version: 2 });
  expect(first?.opts).toMatchObject({ attempts: 5, removeOnComplete: true, removeOnFail: true });
  expect((await queues.embed.getJobCounts()).waiting).toBe(2);
});

it('queues sweep continuations under stable ids', async () => {
  const queues = open(`test-${randomUUID()}`);
  const run = randomUUID();
  const after = randomUUID();
  await queues.enqueueSweepPage(run, after);
  const sweep = await queues.maintenance.getJob(`sweep-${run}-${after}`);
  expect(sweep?.data).toEqual({ run, after });
});
