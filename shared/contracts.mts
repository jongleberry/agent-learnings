import { z } from 'zod';

export const repo = z
  .string()
  .regex(/^(?:[a-z\d.-]+\/)?[a-z\d_.-]+\/[a-z\d_.-]+$/i)
  .max(255)
  .transform((value) => value.toLowerCase())
  .describe('The repository as `owner/name`.');

/** Characters as a person counts them: an emoji or an accented letter is one. */
export const characters = (text: string) => [...new Intl.Segmenter().segment(text)].length;

/** `*`, `**` and `?` make a scope a glob. Every other character, including `[` and `]`, is literal. */
const globCharacters = /[*?]/;

/**
 * A root-anchored repository path: `/` is the whole repository, a path ending in `/` is a folder,
 * and any other path is a file. A path without the leading `/` is read from the root.
 */
export const rootPath = z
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
export const requestedPath = rootPath.refine(
  (value) => !globCharacters.test(value),
  'Search paths name files or folders; use exactPaths to find a glob scope',
);

/**
 * A Git branch name as an agent passes it: case is kept, with no whitespace, control characters,
 * or the characters git forbids in a ref (`~ ^ : ? * [ \`). Rejecting `*` keeps `["*"]` from
 * reading as a branch named `*` when the caller meant every branch.
 */
const branchName = z
  .string()
  .min(1)
  .max(255)
  .refine(
    (value) =>
      Array.from(value).every((character) => {
        const code = character.charCodeAt(0);
        return code > 32 && code !== 127 && !/\s/u.test(character);
      }),
    'A branch name has no whitespace or control characters',
  )
  .refine(
    (value) => !/[~^:?*[\\]/u.test(value),
    'A branch name has none of ~ ^ : ? * [ or a backslash. To cover every branch pass branches: "*", not ["*"]',
  );

export const idSchema = z.uuid();
const note = z.string().trim().min(1).max(2048).describe('What changed and what you verified.');
const sourceSchema = z
  .strictObject({
    harness: z.string().trim().min(1).max(100).describe('The agent harness, such as claude-code.'),
    model: z.string().trim().min(1).max(100).describe('The model that wrote this.'),
    sessionId: z.string().trim().min(1).max(255).describe('The agent session id.'),
    pr: z.int().positive().optional().describe('The pull request number; the agent passes it.'),
    commit: z
      .string()
      .regex(/^[a-f\d]{7,64}$/i)
      .optional()
      .describe('A commit SHA; the agent passes it, the service reads no git state.'),
    evidence: z
      .string()
      .trim()
      .min(1)
      .max(2048)
      .optional()
      .describe('The error text, command, or link that lets another agent verify the claim.'),
  })
  .describe('Where this came from. It has no effect on search.');

/**
 * The most characters a title or description may ever have. The service sets its own, lower caps
 * (see server/learning-limits.mts), so a client accepts anything up to these.
 */
export const hardLimits = { title: 1000, description: 4000 } as const;

/** Trimmed, non-empty text of at most `limit` characters, counted as `characters` counts them. */
const capped = (limit: number) =>
  z
    .string()
    .trim()
    .min(1)
    .refine((value) => characters(value) <= limit, `Use at most ${limit} characters`);

export const learningInputSchema = z.strictObject({
  repository: repo,
  paths: z
    .array(scope)
    .min(1)
    .max(500)
    .describe(
      'Root-anchored scopes, at most 500: `src/a.ts` is `/src/a.ts`, a trailing `/` is a folder, a glob such as `/**/*.test.ts` covers a pattern, and `["/"]` is the whole repository.',
    ),
  title: capped(hardLimits.title).describe(
    'The gotcha, specific enough to find by its symptom. The service caps it (100 characters by default).',
  ),
  description: capped(hardLimits.description).describe(
    'A short summary that search returns in place of the Markdown. The service caps it (500 characters by default).',
  ),
  markdown: z
    .string()
    .min(1)
    .max(12000)
    .refine((value) => value.trim().length > 0)
    .describe('When it applies, what to do, why, and the evidence.'),
  source: sourceSchema,
  branch: branchName
    .nullable()
    .default(null)
    .describe(
      'null for the default branch; the branch name for a learning about a change not yet merged there.',
    ),
});

/** Which branches a read covers; shared by search, stale-path reports, and the overview. */
export const branches = z
  .union([z.literal('*'), z.array(branchName.nullable()).min(1).max(20)])
  .default([null])
  .describe(
    'Which branches to cover: null is the default branch, a name is an unmerged branch. Default [null]. On a PR branch pass [null, "<branch>"]; to list one branch\'s learnings for promotion pass ["<branch>"]; "*" covers every branch.',
  );

// Revisions are PostgreSQL integers.
const revisionVersion = z.int().positive().max(2_147_483_647);

const version = revisionVersion.describe('The version you read; a stale one is a conflict.');
export const updateSchema = learningInputSchema.extend({ version, note });
/** Options for reading one learning by id. */
export const readSchema = z.strictObject({
  countUsage: z
    .boolean()
    .default(true)
    .describe(
      "true (default) counts this read in the learning's usage. false counts nothing: pass it in a sweep, promotion, or cleanup, so the work does not mark the learning used.",
    ),
});

/** The query string of GET /v1/learnings/:id. */
export const readQuerySchema = z.strictObject({
  countUsage: z.enum(['true', 'false']).default('true'),
});

export const archiveSchema = z.strictObject({
  version,
  note,
  source: sourceSchema,
  relatedId: idSchema
    .optional()
    .describe('The learning that replaces this one, or the duplicate you keep.'),
});
export const linkSchema = z.strictObject({
  targetId: idSchema.describe('The learning to link to.'),
  reason: note.describe('Why the two learnings are related.'),
  source: sourceSchema,
});
export type Source = z.infer<typeof sourceSchema>;
export type LearningInput = z.infer<typeof learningInputSchema>;
