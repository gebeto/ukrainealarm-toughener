import { test, beforeAll, afterAll } from 'bun:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createApp, SHARED_MODULES, THREAT_CORE_DIR } from '../server.js';
import path from 'node:path';

let server, base;

beforeAll(async () => {
  server = createApp({ fetchImpl: async () => new Response(null, { status: 500 }), upstreamUrl: 'http://upstream.test/' }).listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
afterAll(() => server.close());

test('serves the web client page at /', async () => {
  const res = await fetch(`${base}/`);
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /text\/html/);
});

test('serves the shared threat-core modules unchanged', async () => {
  assert.deepEqual(SHARED_MODULES, ['assess.js', 'closing.js', 'intensity-music.js']);
  for (const name of SHARED_MODULES) {
    const res = await fetch(`${base}/lib/${name}`);
    assert.equal(res.status, 200, name);
    assert.match(res.headers.get('content-type'), /javascript/, name);
    const source = await readFile(path.join(THREAT_CORE_DIR, name), 'utf8');
    assert.equal(await res.text(), source, name);
  }
});

test('serves the Leaflet script and stylesheet', async () => {
  for (const file of ['leaflet.js', 'leaflet.css']) {
    const res = await fetch(`${base}/vendor/leaflet/${file}`);
    assert.equal(res.status, 200, file);
    await res.arrayBuffer();
  }
});

test('does not expose server, extension or unlisted package files', async () => {
  for (const p of ['/server.js', '/package.json', '/lib/content.js', '/lib/manifest.json', '/lib/radar.js', '/lib/package.json', '/lib/index.js', '/lib/../server.js', '/vendor/leaflet/../package.json']) {
    const res = await fetch(`${base}${p}`);
    assert.equal(res.status, 404, p);
    await res.arrayBuffer();
  }
});
