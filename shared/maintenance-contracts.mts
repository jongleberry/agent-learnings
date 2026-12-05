import { z } from 'zod';
import { branches, repo, rootPath } from './contracts.mjs';

/**
 * Files are named, never matched: a `*` or `?` in a listed file is part of its name and compared
 * literally, so one such file cannot reject the whole list. A folder is not a file.
 */
const listedFile = rootPath.refine(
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
      'Every file of one checkout of the repository, such as the committed tree from `git -c core.quotePath=false ls-tree -r --name-only --full-tree HEAD` (root-relative from any folder; without quotePath=false git quotes non-ASCII names). A scope that matches none of them is stale.',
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
