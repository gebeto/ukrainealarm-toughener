import { test, beforeAll, afterAll } from 'bun:test';
import assert from 'node:assert/strict';
import { encode } from '@msgpack/msgpack';
import { createApp } from '../server.js';

// Minimal non-obfuscated snapshot with one track (values are degrees ×1000).
const snapshot = encode({
  at: 1767049453, s: 42, src: [], k: ['shahed'], dr: {}, ob: 0,
  t: [['abc', 1, 'shahed', null, 90, 1767049000, 1767049400, 0, 50450, 30520, null, [50000, 30000, 0], null,
    null, 12, null, 80, ['Kyiv'], 1, 'N', null, 'Kyiv', null]],
});

let upstream; // (url) => Promise<Response>
let calls = 0;
const fetchImpl = async (url, opts) => { calls++; return upstream(url, opts); };
let server, base;

beforeAll(async () => {
  server = createApp({ fetchImpl, upstreamUrl: 'http://upstream.test/osint.mp' }).listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
afterAll(() => server.close());

const ok = () => new Response(snapshot, { status: 200 });
const get = async (path) => {
  const res = await fetch(base + path);
  return { status: res.status, type: res.headers.get('content-type'), body: await res.json() };
};

test('returns decoded summary JSON', async () => {
  upstream = ok;
  const { status, type, body } = await get('/osint');
  assert.equal(status, 200);
  assert.match(type, /application\/json/);
  assert.equal(body.count, 1);
  assert.equal(body.tracks.length, 1);
  assert.equal(body.at, new Date(1767049453 * 1000).toISOString());
  assert.deepEqual([body.tracks[0].lat, body.tracks[0].lng], [50.45, 30.52]);
});

test('returns GeoJSON when format=geojson', async () => {
  upstream = ok;
  const { status, body } = await get('/osint?format=geojson');
  assert.equal(status, 200);
  assert.equal(body.type, 'FeatureCollection');
  assert.ok(Array.isArray(body.features) && body.features.length > 0);
  const pos = body.features.find((f) => f.properties.role === 'position');
  assert.equal(pos.properties.rotation, 90);
  assert.equal(pos.geometry.type, 'Polygon');
});

test('rejects unknown format with 400', async () => {
  upstream = ok;
  const { status, body } = await get('/osint?format=xml');
  assert.equal(status, 400);
  assert.equal(typeof body.error, 'string');
});

test('maps upstream non-2xx to 502', async () => {
  upstream = async () => new Response('down', { status: 503 });
  const { status, body } = await get('/osint');
  assert.equal(status, 502);
  assert.match(body.error, /503/);
});

test('maps network errors to 502', async () => {
  upstream = async () => { throw new TypeError('fetch failed'); };
  const { status, body } = await get('/osint');
  assert.equal(status, 502);
  assert.equal(typeof body.error, 'string');
});

test('maps undecodable payload to 502', async () => {
  upstream = async () => new Response(new Uint8Array([0xc1, 0xff, 0x00]), { status: 200 });
  const { status, body } = await get('/osint');
  assert.equal(status, 502);
  assert.equal(typeof body.error, 'string');
});

test('fetches upstream once per request', async () => {
  upstream = ok;
  const start = calls;
  await get('/osint');
  await get('/osint');
  assert.equal(calls - start, 2);
});

test('keeps serving after an upstream failure', async () => {
  upstream = async () => { throw new Error('boom'); };
  assert.equal((await get('/osint')).status, 502);
  upstream = ok;
  assert.equal((await get('/osint')).status, 200);
});
