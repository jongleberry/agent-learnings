// Verify the pnpm tarball before extraction. Keep the digests with the installer
// because GitHub needs the application lockfile to have a single YAML document.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const destination = process.argv[2] ?? '/usr/local/bin';
const { packageManager } = JSON.parse(readFileSync('package.json', 'utf8'));
const version = /^pnpm@(\d+\.\d+\.\d+)$/.exec(packageManager)?.[1];
if (!version) throw new Error(`packageManager must name an exact pnpm version: ${packageManager}`);

const architectures = { x64: 'x64', arm64: 'arm64', ppc64: 'ppc64' };
const architecture = architectures[process.arch];
if (process.platform !== 'linux' || !architecture) {
  throw new Error(`No glibc pnpm executable for ${process.platform}-${process.arch}`);
}
const name = `@pnpm/exe.linux-${architecture}`;

const integrities = new Map([
  [
    '@pnpm/exe.linux-x64@12.26.0',
    'sha512-MZiMSTkC8buH3EGfkDootc2WvE/5tUzXhrM6hVcCgDWS7WbU7AefjLAp7hEjBw74E88JXglp7d+A0BSbRt91yA==',
  ],
  [
    '@pnpm/exe.linux-arm64@12.26.0',
    'sha512-UrKGXpcTmvm7S8nEMCcJk0nRq/GtuJU+bhYaXtjQ/9nKT9HEINmMLEZJeli9wfgfgr+cWP1hv4SPhgZAOERX/w==',
  ],
  [
    '@pnpm/exe.linux-ppc64@12.26.0',
    'sha512-viCV1LiKWKRKG0OXJV0Sgw6kQ5mm2LpAb2oymCSOP6ASM/AY8yBNYCQP9m9kToI7ajhxRNxqG3YZpuSuxs9/3A==',
  ],
]);
const expected = integrities.get(`${name}@${version}`);
if (!expected) throw new Error(`No pinned integrity for ${name}@${version}`);

const directory = mkdtempSync(join(tmpdir(), 'pnpm-'));
try {
  execFileSync('npm', ['pack', `${name}@${version}`, '--pack-destination', directory], {
    stdio: ['ignore', 'ignore', 'inherit'],
  });
  const tarball = join(directory, `pnpm-exe.linux-${architecture}-${version}.tgz`);
  const actual = `sha512-${createHash('sha512').update(readFileSync(tarball)).digest('base64')}`;
  if (actual !== expected)
    throw new Error(`${name}@${version} does not match its pinned integrity`);
  execFileSync(
    'tar',
    ['-xzf', tarball, '-C', destination, '--strip-components=1', 'package/pnpm'],
    { stdio: 'inherit' },
  );
} finally {
  rmSync(directory, { recursive: true, force: true });
}
