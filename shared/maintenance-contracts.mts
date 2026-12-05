import { z } from 'zod';
import { branches, repo } from './contracts.mjs';

/**
 * A file of the checkout, root-anchored like a scope (the leading `/` is optional). Files are named,
 * never matched, and are not saved scopes: any character git allows in a name, such as `*`, `?`, a
 * backslash or a tab, is kept literally, so one unusual name cannot reject the whole list. A folder
 * (a trailing `/`), an empty, `.` or `..` segment, and a NUL are rejected.
 */
const listedFile = z
  .string()
  .min(1)
  .max(4096)
  .transform((value) => (value.startsWith('/') ? value : `/${value}`))
  .refine(
    (value) =>
      !value.includes('\0') &&
      value
        .slice(1)
        .split('/')
        .every((part) => part !== '' && part !== '.' && part !== '..'),
    'List the files of one checkout, such as src/index.ts; a folder path ends in /',
  );
/** The most files one stale-path report accepts. */
const maxListedFiles = 100_000;
export const stalePathsSchema = z.strictObject({
  repository: repo,
  files: z
    .array(listedFile)
    .min(1)
    .max(maxListedFiles)
    .describe(
      'Every file of one checkout of the repository, such as the committed tree from `git ls-tree -r -z --name-only --full-tree HEAD` split on NUL (root-relative from any folder; without -z git quotes names with a tab, quote, backslash, or non-ASCII character). A scope that matches none of them is stale.',
    ),
  branches,
});
export const overviewSchema = z.strictObject({
  repository: repo,
  branches,
  depth: z
    .int()
    .min(1)
    .max(10)
    .default(2)
    .describe(
      'How many folder segments a count groups by; 2 turns /server/sql/ into /server/sql/.',
    ),
});

export type StalePathsInput = z.infer<typeof stalePathsSchema>;
export type OverviewInput = z.infer<typeof overviewSchema>;
