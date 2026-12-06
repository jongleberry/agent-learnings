import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { expect, it } from 'vitest';

const root = resolve(import.meta.dirname, '..');
// Inline links, with or without a title in any delimiter, and reference definitions (`[name]: target`).
const link =
  /\]\(<?([^)\s#>]+)>?(?:#[^)\s]*)?(?:\s+(?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\((?:\\.|[^)\\])*\)))?\)|^\s*\[[^\]]+\]:\s*<?([^\s#>]+)/gm;

function markdownFiles(): string[] {
  const roots = ['docs', 'plugins'].flatMap((directory) =>
    // no-mistakes-disable-next-line test-no-live-repository-scan -- the policy under test is that the repository's own Markdown links resolve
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

it('finds the destination of every inline and reference link form', () => {
  const markdown = [
    '[a](a.md) [b](b.md "B") [c](c.md \'C\') [d](d.md (D)) [e](<e.md>) [f](f.md#part)',
    '[g](g.md \'it\\\'s\') [h](h.md "say \\"hi\\"") [i](i.md (a \\) b))',
    '[ref]: ref.md',
    '  [angled]: <angled.md#x>',
  ].join('\n');
  expect([...markdown.matchAll(link)].map((match) => match[1] ?? match[2])).toEqual([
    'a.md',
    'b.md',
    'c.md',
    'd.md',
    'e.md',
    'f.md',
    'g.md',
    'h.md',
    'i.md',
    'ref.md',
    'angled.md',
  ]);
});
