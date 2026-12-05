import { vi } from 'vitest';
import { z } from 'zod';
import { createApi } from '../../server/api.mjs';
import type { Embed } from '../../server/embeddings.mjs';
import type { LearningInput } from '../../shared/contracts.mjs';
import type { Learning, LearningSummary } from '../../shared/responses.mjs';

export const id = '018f164f-2e8e-7fff-b000-000000000001';
export const targetId = '018f164f-2e8e-7fff-b000-000000000002';
export const source = { harness: 'codex', model: 'sol', sessionId: 'review-1' };
export const input: LearningInput = {
  repository: 'vouchington/vouchington',
  paths: ['/src/a/', '/src/b.ts'],
  title: 'Use transactions',
  description: 'Run paired writes in one transaction.',
  markdown: 'Run the two writes in a transaction.',
  source,
  branch: null,
};
export const item: Learning = {
  ...input,
  id,
  version: 1,
  note: null,
  archived: false,
  machine: 'laptop',
  createdAt: '2026-12-04T10:00:00.000001+00:00',
  updatedAt: '2026-12-04T10:00:00.000001+00:00',
  links: [],
  usage: { searchHits: 0, reads: 0, lastUsedAt: null },
};
export const summary: LearningSummary = {
  id,
  repository: input.repository,
  paths: input.paths,
  title: input.title,
  description: input.description,
  version: 1,
  branch: null,
  archived: false,
  createdAt: item.createdAt,
  updatedAt: item.updatedAt,
  matchedPaths: [],
  links: [],
  usage: item.usage,
};
export const token = 'local-fixture-token-for-test';
/** The next-page cursor of a search response. */
export const nextCursor = async (response: Response) =>
  z.object({ nextCursor: z.string().nullable() }).parse(await response.json()).nextCursor;

export function fixture(embed?: Embed, limits?: { title: number; description: number }) {
  const enqueueEmbed = vi.fn().mockResolvedValue(undefined);
  const store = {
    authenticate: vi.fn(async (value: string) => (value === token ? 'laptop' : null)),
    create: vi.fn().mockResolvedValue(item),
    get: vi.fn().mockResolvedValue(item),
    history: vi.fn().mockResolvedValue([item]),
    update: vi.fn().mockResolvedValue({ ...item, version: 2 }),
    archive: vi.fn().mockResolvedValue({ ...item, version: 2, archived: true }),
    link: vi.fn().mockResolvedValue(true),
    search: vi.fn().mockResolvedValue({ results: [summary], next: null }),
    recordUsage: vi.fn().mockResolvedValue(undefined),
    stalePaths: vi.fn().mockResolvedValue([]),
    overview: vi.fn().mockResolvedValue({ active: 0, archived: 0, byBranch: [], folders: [] }),
  };
  const app = createApi(store, { embed, enqueueEmbed, limits });
  const request = async (method: string, path: string, body?: unknown) =>
    app.request(path, {
      method,
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  return { store, app, request, enqueueEmbed };
}
