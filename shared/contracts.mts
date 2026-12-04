import { z } from 'zod';

const repo = z
  .string()
  .regex(/^(?:[a-z\d.-]+\/)?[a-z\d_.-]+\/[a-z\d_.-]+$/i)
  .max(255)
  .transform((value) => value.toLowerCase());
const path = z
  .string()
  .min(1)
  .max(1024)
  .refine((value) => {
    const parts = value.replace(/\/$/, '').split('/');
    return (
      Array.from(value).every((character) => {
        const code = character.charCodeAt(0);
        return code >= 32 && code !== 127 && code !== 92;
      }) && parts.every((part) => part !== '' && part !== '.' && part !== '..')
    );
  }, 'Use a repository-relative Git path');
const paths = z.array(path).max(500);
const note = z.string().trim().min(1).max(2048);
export const idSchema = z.uuid();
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
export const learningInputSchema = z.strictObject({
  repository: repo,
  paths,
  title: z.string().trim().min(1).max(200),
  markdown: z
    .string()
    .min(1)
    .max(12000)
    .refine((value) => value.trim().length > 0),
  source: sourceSchema,
});
/** The query a search runs: exact mode keeps surrounding spaces, the other modes trim them. */
export const searchQuery = (mode: string, query: string) =>
  mode === 'exact' ? query : query.trim();
/** Characters as a person counts them: an emoji or an accented letter is one. */
const characters = (text: string) => [...new Intl.Segmenter().segment(text)].length;
export const searchSchema = z
  .strictObject({
    repository: repo,
    paths: paths.optional(),
    // Not trimmed here: an exact query matches its leading and trailing spaces too. The other
    // modes trim it (searchQuery), and the 3,000-character limit applies after that.
    query: z
      .string()
      .optional()
      .describe(
        'Required except in path mode. Trimmed, then at most 3,000 characters; exact mode keeps surrounding spaces, counts them, and needs at least 3 characters.',
      ),
    mode: z.enum(['path', 'text', 'exact', 'semantic', 'hybrid']),
    limit: z.int().min(1).max(50).default(10),
    excludeId: idSchema.optional(),
  })
  .superRefine((input, context) => {
    if (input.mode === 'path' && !input.paths?.length)
      context.addIssue({ code: 'custom', path: ['paths'], message: 'Supply at least one path' });
    // A path search needs no query, but one it is given must still be valid.
    if (input.mode === 'path' && input.query === undefined) return;
    if (!input.query?.trim()) {
      context.addIssue({ code: 'custom', path: ['query'], message: 'Supply a query' });
    } else if (searchQuery(input.mode, input.query).length > 3000) {
      context.addIssue({
        code: 'custom',
        path: ['query'],
        message: 'A query can have at most 3000 characters',
      });
    } else if (input.mode === 'exact' && characters(input.query) < 3) {
      context.addIssue({
        code: 'custom',
        path: ['query'],
        message: 'An exact query needs at least 3 characters',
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
  links: Link[];
  usage: Usage;
  matchedPaths?: string[];
}
