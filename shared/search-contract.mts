import { z } from 'zod';
import { branches, characters, idSchema, repo, requestedPath, rootPath } from './contracts.mjs';

const searchText = z.string().trim().min(1).max(3000);
export const searchSchema = z
  .strictObject({
    repository: repo,
    paths: z
      .array(requestedPath)
      .min(1)
      .max(500)
      .optional()
      .describe(
        'Files or folders. Matches learnings scoped to them, to a folder above them, to anything under a folder, or to the root.',
      ),
    exactPaths: z
      .array(rootPath)
      .min(1)
      .max(500)
      .optional()
      .describe('Matches learnings saved with exactly one of these scopes. Not with paths.'),
    contains: z
      .array(z.string().max(3000))
      .min(1)
      .max(10)
      .optional()
      .describe(
        'Literal, case-insensitive substrings of the title, description, or Markdown; every one must appear. Each needs at least 3 characters.',
      ),
    textSearch: searchText
      .optional()
      .describe('Full-text words that must appear (stemmed); also ranks the results.'),
    semanticSearch: searchText
      .optional()
      .describe('Ranks the results by meaning; never removes a result. Not with since.'),
    branches,
    archived: z
      .boolean()
      .default(false)
      .describe('false (default) searches active learnings, true archived ones.'),
    excludeIds: z
      .array(idSchema)
      .max(100)
      .optional()
      .describe('Up to 100 learning ids to leave out.'),
    since: z.iso
      .datetime({ offset: true })
      .optional()
      .describe('Only learnings saved at or after this time, oldest first.'),
    unusedSince: z.iso
      .date()
      .optional()
      .describe(
        'A UTC date, YYYY-MM-DD. Only learnings with no search hit and no read on or after that day, including learnings never used. A search with any usage filter or order "leastUsed" is maintenance: it does not count search hits.',
      ),
    maxSearchHits: z
      .int()
      .min(0)
      .max(2_147_483_647)
      .optional()
      .describe(
        'Only learnings returned by search at most this many times in all; 0 finds those never returned by search. Counts no search hits.',
      ),
    maxReads: z
      .int()
      .min(0)
      .max(2_147_483_647)
      .optional()
      .describe(
        'Only learnings fetched by id at most this many times in all. Counts no search hits.',
      ),
    order: z
      .enum(['relevance', 'leastUsed'])
      .default('relevance')
      .describe(
        'relevance (default) ranks by textSearch and semanticSearch. leastUsed lists the fewest searchHits + reads first, then the oldest lastUsedAt (never used first), then the oldest updatedAt, then id; textSearch only filters. Not with since or semanticSearch. Counts no search hits.',
      ),
    countUsage: z
      .boolean()
      .default(true)
      .describe(
        'true (default) counts a search hit for each result. false counts none: pass it in a sweep, promotion, or cleanup, so the work does not mark learnings used.',
      ),
    cursor: z
      .string()
      .max(2000)
      .optional()
      .describe('The nextCursor of the previous page; send the same filters with it.'),
    limit: z.int().min(1).max(50).default(10).describe('Page size, 1 to 50 (default 10).'),
  })
  .superRefine((input, context) => {
    if (input.paths && input.exactPaths)
      context.addIssue({
        code: 'custom',
        path: ['exactPaths'],
        message: 'Use paths or exactPaths, not both',
      });
    if (input.since !== undefined && input.semanticSearch !== undefined)
      context.addIssue({
        code: 'custom',
        path: ['semanticSearch'],
        message: 'since orders results by time, so it cannot be ranked by semanticSearch',
      });
    if (input.order === 'leastUsed') {
      for (const field of ['since', 'semanticSearch'] as const)
        if (input[field] !== undefined)
          context.addIssue({
            code: 'custom',
            path: [field],
            message: `order leastUsed orders by usage, so it cannot be combined with ${field}`,
          });
    }
    for (const [index, value] of (input.contains ?? []).entries()) {
      // A literal keeps its spaces, so they count, but it needs some other character.
      if (!value.trim() || characters(value) < 3)
        context.addIssue({
          code: 'custom',
          path: ['contains', index],
          message: 'A contains value needs at least 3 characters, not only spaces',
        });
    }
  });

/** A maintenance search reviews usage or sweeps, so it must not count the search hits it would cause. */
export const isMaintenanceSearch = (input: SearchInput) =>
  !input.countUsage ||
  input.order === 'leastUsed' ||
  input.unusedSince !== undefined ||
  input.maxSearchHits !== undefined ||
  input.maxReads !== undefined;

export type SearchInput = z.infer<typeof searchSchema>;
