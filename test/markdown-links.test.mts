import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { expect, it } from 'vitest';

const root = resolve(import.meta.dirname, '..');
// Inline links, with or without a title, and reference definitions (`[name]: target`).
const link = /\]\(<?([^)\s#>]+)>?(?:#[^)\s]*)?(?:\s+"[^"]*")?\)|^\s*\[[^\]]+\]:\s*<?([^\s#>]+)/gm;

function markdownFiles(): string[] {
  const roots = ['docs', 'plugins'].flatMap((directory) =>
    readdirSync(join(root, directory), { recursive: true, encoding: 'utf8' })
      .filter((name) => name.endsWith('.md') && !name.includes('node_modules'))
      .map((name) => join(root, directory, name)),
  );
  return [join(root, 'README.md'), ...roots];
}

it('points every repository-relative Markdown link at a file that exists', () => {
  const broken = markdownFiles().flatMap((file) =>
    [...readFileSync(file, 'utf8').matchAll(link)]
      .map((match) => match[1] ?? match[2] ?? '')
      .filter((target) => !/^[a-z]+:/i.test(target))
      .filter((target) => !existsSync(resolve(dirname(file), target)))
      .map((target) => `${file.slice(root.length + 1)}: ${target}`),
  );
  expect(broken).toEqual([]);
});
