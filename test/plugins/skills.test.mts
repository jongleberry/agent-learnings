import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const plugins = join(import.meta.dirname, '../../plugins');
const claude = join(plugins, 'claude-code/skills');
const codex = join(plugins, 'codex/skills');

function files(dir: string, prefix = ''): string[] {
  return readdirSync(join(dir, prefix), { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? files(dir, join(prefix, entry.name)) : [join(prefix, entry.name)],
  );
}

describe('plugin skills', () => {
  it('keeps the Claude Code and Codex copies identical', () => {
    const names = files(claude);
    expect(files(codex)).toEqual(names);
    for (const name of names) {
      expect(readFileSync(join(codex, name), 'utf8')).toBe(
        readFileSync(join(claude, name), 'utf8'),
      );
    }
  });

  it.each(readdirSync(claude))('%s has a short description and body', (skill) => {
    const text = readFileSync(join(claude, skill, 'SKILL.md'), 'utf8');
    const description = /^description: (.+)$/m.exec(text)?.[1] ?? '';
    expect(description.startsWith('Use when')).toBe(true);
    expect(description.length).toBeLessThan(400);
    expect(text.split('\n').length).toBeLessThanOrEqual(80);
    expect(text).toContain(`name: ${skill}`);
  });
});
