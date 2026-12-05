// Installs the pnpm release that pnpm-lock.yaml resolved for package.json's packageManager range,
// as a native executable, after checking the platform package's tarball against the SHA-512 digest
// the lockfile records.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const destination = process.argv[2] ?? '/usr/local/bin';

const architectures = { x64: 'x64', arm64: 'arm64', ppc64: 'ppc64' };
const architecture = architectures[process.arch];
if (process.platform !== 'linux' || !architecture) {
  throw new Error(`No glibc pnpm executable for ${process.platform}-${process.arch}`);
}
const name = `@pnpm/exe.linux-${architecture}`;

const lockfile = readFileSync('pnpm-lock.yaml', 'utf8');
const version =
  /\n {4}packageManagerDependencies:\n {6}pnpm:\n {8}specifier: [^\n]+\n {8}version: (\d+\.\d+\.\d+)\n/.exec(
    lockfile,
  )?.[1];
if (!version)
  throw new Error('pnpm-lock.yaml records no resolved pnpm under packageManagerDependencies');
const entry = `\n  '${name}@${version}':\n    resolution: {integrity: `;
const start = lockfile.indexOf(entry);
if (start === -1) throw new Error(`pnpm-lock.yaml has no integrity for ${name}@${version}`);
const expected = lockfile.slice(start + entry.length, lockfile.indexOf('}', start + entry.length));

const directory = mkdtempSync(join(tmpdir(), 'pnpm-'));
try {
  execFileSync('npm', ['pack', `${name}@${version}`, '--pack-destination', directory], {
    stdio: ['ignore', 'ignore', 'inherit'],
  });
  const tarball = join(directory, `pnpm-exe.linux-${architecture}-${version}.tgz`);
  const actual = `sha512-${createHash('sha512').update(readFileSync(tarball)).digest('base64')}`;
  if (actual !== expected) throw new Error(`${name}@${version} does not match pnpm-lock.yaml`);
  execFileSync(
    'tar',
    ['-xzf', tarball, '-C', destination, '--strip-components=1', 'package/pnpm'],
    { stdio: 'inherit' },
  );
} finally {
  rmSync(directory, { recursive: true, force: true });
}
