// Identifies what an eval run measured: the built MCP client and server in dist/, and the suite's
// cases, graders, and mocks. Both arms of one comparison must share it. Results, the suite's own
// records, and the generated tools/list are left out: the tools/list differs between the arms by
// design, and it is generated from dist/, which is included.
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

const files = (dir) =>
  readdirSync(dir, { withFileTypes: true, recursive: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name));

/** A hex digest of dist/ and the eval suite under root, the same for the same inputs. */
export const fingerprint = (root) => {
  const suite = join(root, 'plugins/claude-code/evals');
  // The records a run writes or a person reads are not inputs to it.
  const skipped = [
    'results',
    'mocks/agent-learnings/_tools.json',
    'README.md',
    'HISTORY.md',
    'AGENTS.md',
    'cases.csv',
  ].map((name) => join(suite, name));
  const inputs = [...files(join(root, 'dist')), ...files(suite)]
    .filter((path) => !skipped.some((skip) => path === skip || path.startsWith(`${skip}/`)))
    .map((path) => relative(root, path))
    // By code unit, so the order does not depend on the locale.
    .toSorted((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const hash = createHash('sha256');
  for (const path of inputs) hash.update(`${path}\0`).update(readFileSync(join(root, path)));
  return hash.digest('hex');
};

/** The sha256 of one file, to tie a run's metadata to the JSON summary it describes. */
export const fileDigest = (path) => createHash('sha256').update(readFileSync(path)).digest('hex');
