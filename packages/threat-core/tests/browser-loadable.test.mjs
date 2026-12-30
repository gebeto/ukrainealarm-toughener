// The modules served raw at /lib/ by targets-server must load in a browser without a bundler,
// so they may not import anything (a bare specifier would not resolve there).
import { test } from 'bun:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const SERVED = ['assess.js', 'closing.js', 'intensity-music.js'];
const IMPORT = /^\s*(import\b|export\s+(\*|\{[^}]*\})\s+from\b)|\bimport\s*\(/m;

test('served modules contain no imports', async () => {
  for (const name of SERVED) {
    const source = await readFile(new URL(`../${name}`, import.meta.url), 'utf8');
    assert.doesNotMatch(source, IMPORT, name);
  }
});
