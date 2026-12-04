import { z } from 'zod';

const repo = z
  .string()
  .regex(/^(?:[a-z\d.-]+\/)?[a-z\d_.-]+\/[a-z\d_.-]+$/i)
  .max(255)
  .transform((value) => value.toLowerCase());

/** Characters as a person counts them: an emoji or an accented letter is one. */
export const characters = (text: string) => [...new Intl.Segmenter().segment(text)].length;

/** `*`, `**` and `?` make a scope a glob. Every other character, including `[` and `]`, is literal. */
const globCharacters = /[*?]/;

/**
 * A root-anchored repository path: `/` is the whole repository, a path ending in `/` is a folder,
 * and any other path is a file. A path without the leading `/` is read from the root.
 */
const rootPath = z
  .string()
  .min(1)
  .max(1024)
  .transform((value) => (value.startsWith('/') ? value : `/${value}`))
  .refine((value) => {
    const parts = value.slice(1).replace(/\/$/, '').split('/');
    return (
      Array.from(value).every((character) => {
        const code = character.charCodeAt(0);
        return code >= 32 && code !== 127 && code !== 92;
      }) &&
      (value === '/' || parts.every((part) => part !== '' && part !== '.' && part !== '..'))
    );
  }, 'Use a root-anchored repository path such as /, /src/, or /src/index.ts');
/** A saved scope may be a glob such as `/server/sql/*.sql` or `/**\/*.test.ts`. */
const scope = rootPath;
/** A path to search for names a file or folder; only saved scopes are globs. */
const requestedPath = rootPath.refine(
  (value) => !globCharacters.test(value),
  'Search paths name files or folders; use exactPaths to find a glob scope',
);

export const idSchema = z.uuid();
const note = z.string().trim().min(1).max(2048);
const sourceSchema = z.strictObject({
  harness: z.string().trim().min(1).max(100),
  model: z.string().trim().min(1).max(100),
  sessionId: z.string().trim().min(1).max(255),
  branch: z.string().max(255).optional(),
  pr: z.int().positive().optional(),
  commit: z
    .string()
    .regex(/^[a-f\d]{7,64}$/i)
    .optional(),
  evidence: z.string().trim().min(1).max(2048).optional(),
});

/**
 * The most characters a title or description may ever have. The service sets its own, lower caps
 * (see server/learning-limits.mts), so a client accepts anything up to these.
 */
export const hardLimits = { title: 1000, description: 4000 } as const;

export const learningInputSchema = z.strictObject({
  repository: repo,
  paths: z
    .array(scope)
    .min(1)
    .max(500)
    .describe('Root-anchored scopes; use ["/"] for guidance that applies to the whole repository.'),
  title: z.string().trim().min(1).max(hardLimits.title),
  description: z
    .string()
    .trim()
    .min(1)
    .max(hardLimits.description)
    .describe('A short summary that search returns in place of the Markdown.'),
  markdown: z
    .string()
    .min(1)
    .max(12000)
    .refine((value) => value.trim().length > 0),
  source: sourceSchema,
});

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
      .array(scope)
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
    archived: z
      .boolean()
      .default(false)
      .describe('false (default) searches active learnings, true archived ones.'),
    excludeIds: z.array(idSchema).max(100).optional(),
    since: z.iso
      .datetime({ offset: true })
      .optional()
      .describe('Only learnings saved at or after this time, oldest first.'),
    cursor: z
      .string()
      .max(2000)
      .optional()
      .describe('The nextCursor of the previous page; send the same filters with it.'),
    limit: z.int().min(1).max(50).default(10),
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

// Revisions are PostgreSQL integers.
const revisionVersion = z.int().positive().max(2_147_483_647);

export const updateSchema = learningInputSchema.extend({ version: revisionVersion, note });
export const archiveSchema = z.strictObject({
  version: revisionVersion,
  note,
  source: sourceSchema,
  relatedId: idSchema.optional(),
});
export const linkSchema = z.strictObject({
  targetId: idSchema,
  reason: note,
  source: sourceSchema,
});
export type Source = z.infer<typeof sourceSchema>;
export type LearningInput = z.infer<typeof learningInputSchema>;
export type SearchInput = z.infer<typeof searchSchema>;
interface Link {
  id: string;
  fromId: string;
  toId: string;
  reason: string;
  source: Source;
  machine: string;
}
/** How often a learning was used, totaled over all days. Counts exclude the request that reads them. */
interface Usage {
  /** Times it was returned by search. */
  searchHits: number;
  /** Times it was fetched by id. */
  reads: number;
  /** The most recent UTC day (YYYY-MM-DD) it was used, or null if it never was. */
  lastUsedAt: string | null;
}
export interface Learning extends LearningInput {
  id: string;
  version: number;
  archived: boolean;
  note: string | null;
  machine: string;
  createdAt: string;
  updatedAt: string;
  links: Link[];
  usage: Usage;
}
/** A linked learning as search shows it: who it is and why it is linked, never its content. */
interface LinkSummary {
  learningId: string;
  title: string;
  reason: string;
  /** `outgoing` when this learning links to the other, `incoming` when the other links here. */
  direction: 'outgoing' | 'incoming';
}
/** A search result: the description stands in for the Markdown, which `get` returns. */
export interface LearningSummary {
  id: string;
  repository: string;
  paths: string[];
  title: string;
  description: string;
  version: number;
  archived: boolean;
  createdAt: string;
  updatedAt: string;
  /** The saved scopes that matched `paths` or `exactPaths`; empty without a path filter. */
  matchedPaths: string[];
  links: LinkSummary[];
  usage: Usage;
}
/** The ranking signals a search applied, in the order they were requested. */
export type Ranking = ('text' | 'semantic')[];
export interface SearchResponse {
  results: LearningSummary[];
  /** Pass as `cursor`, with the same filters, for the next page; null on the last page. */
  nextCursor: string | null;
  ranking: Ranking;
}
