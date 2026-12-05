import { readFileSync } from 'node:fs';
import { findPackageJSON } from 'node:module';
import { z } from 'zod';

/** The version in the nearest package.json: the repository's in a checkout, the package's when installed. */
export function packageVersion(): string {
  const file = findPackageJSON(import.meta.url)!;
  return z.object({ version: z.string() }).parse(JSON.parse(readFileSync(file, 'utf8'))).version;
}
