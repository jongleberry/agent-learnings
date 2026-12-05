import { z } from 'zod';
import { branches, repo, requestedPath } from './contracts.mjs';

/** Files are named, never matched: a glob character is a mistake, and a folder is not a file. */
const listedFile = requestedPath.refine(
  (value) => !value.endsWith('/'),
  'List files, not folders; a folder path ends in /',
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
      'Every file of one checkout of the repository, such as the lines of `git ls-files`. A scope that matches none of them is stale.',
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
