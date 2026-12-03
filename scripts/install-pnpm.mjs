// Installs the pnpm that package.json names, after checking the tarball against
// the SHA-512 digest that pnpm-lock.yaml records for it.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const { packageManager } = JSON.parse(readFileSync('package.json', 'utf8'));
const version = /^pnpm@(\d+\.\d+\.\d+)$/.exec(packageManager)?.[1];
if (!version) throw new Error(`packageManager must name an exact pnpm version: ${packageManager}`);

const lockfile = readFileSync('pnpm-lock.yaml', 'utf8');
const entry = `\n  pnpm@${version}:\n    resolution: {integrity: `;
const start = lockfile.indexOf(entry);
if (start === -1) throw new Error(`pnpm-lock.yaml has no integrity for pnpm@${version}`);
const expected = lockfile.slice(start + entry.length, lockfile.indexOf('}', start + entry.length));

const directory = mkdtempSync(join(tmpdir(), 'pnpm-'));
try {
  execFileSync('npm', ['pack', `pnpm@${version}`, '--pack-destination', directory], {
    stdio: 'ignore',
  });
  const tarball = join(directory, `pnpm-${version}.tgz`);
  const actual = `sha512-${createHash('sha512').update(readFileSync(tarball)).digest('base64')}`;
  if (actual !== expected) throw new Error(`pnpm@${version} does not match pnpm-lock.yaml`);
  execFileSync('npm', ['install', '--global', tarball], { stdio: 'inherit' });
} finally {
  rmSync(directory, { recursive: true, force: true });
}
