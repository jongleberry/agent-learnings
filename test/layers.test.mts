import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// Layers each source layer must not reach, by any import form TypeScript accepts:
// static and type-only imports, re-exports, dynamic imports and inline import types.
const forbidden: Record<string, string[]> = {
  client: ['server'],
  server: ['client'],
  shared: ['client', 'server'],
};
const root = resolve(import.meta.dirname, '..');
const specifier = /(?:\bfrom\s*|\bimport\s*\(\s*|^\s*import\s+)(['"])([^'"]+)\1/gm;

function layerOf(path: string): string {
  return relative(root, path).split('/')[0] ?? '';
}

function violations(file: string, source: string): string[] {
  const blocked = forbidden[layerOf(file)] ?? [];
  return [...source.matchAll(specifier)]
    .map((match) => match[2] ?? '')
    .filter((target) => target.startsWith('.'))
    .filter((target) => blocked.includes(layerOf(resolve(dirname(file), target))));
}

function sources(directory: string): string[] {
  // no-mistakes-disable-next-line test-no-live-repository-scan -- the policy under test is the import layering of the repository's own sources
  return readdirSync(directory, { recursive: true, encoding: 'utf8' })
    .filter((name) => name.endsWith('.mts'))
    .map((name) => join(directory, name));
}

function at(path: string): string {
  return join(root, path);
}

describe('layer boundaries', () => {
  it('rejects cross-layer imports in every form and at any depth', () => {
    expect(violations(at('shared/a.mts'), "type S = import('../server/store.mjs').Store;")).toEqual(
      ['../server/store.mjs'],
    );
    expect(
      violations(
        at('shared/a/b/schema.mts'),
        "import type { Store } from '../../../server/store.mjs';",
      ),
    ).toEqual(['../../../server/store.mjs']);
    expect(violations(at('server/a.mts'), "export { run } from '../client/cli-core.mjs';")).toEqual(
      ['../client/cli-core.mjs'],
    );
    expect(violations(at('client/a.mts'), "const m = await import('../server/api.mjs');")).toEqual([
      '../server/api.mjs',
    ]);
    expect(violations(at('client/a.mts'), "import '../server/side-effect.mjs';")).toEqual([
      '../server/side-effect.mjs',
    ]);
  });

  it('accepts shared contracts, same-layer modules and packages', () => {
    const source = [
      "import { z } from 'zod';",
      "import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';",
      "import type { Learning } from '../shared/contracts.mjs';",
      "import { api } from './cli-api.mjs';",
    ].join('\n');
    expect(violations(join(root, 'client/a.mts'), source)).toEqual([]);
  });

  it('holds for the repository sources', () => {
    const found = Object.keys(forbidden)
      .flatMap((layer) => sources(join(root, layer)))
      .flatMap((file) => violations(file, readFileSync(file, 'utf8')).map((t) => `${file}: ${t}`));
    expect(found).toEqual([]);
  });
});
