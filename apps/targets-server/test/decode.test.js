import { test } from 'bun:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { decodeBuffer, decodeFile, headingTriangle, normalizeHeading, toGeoJSON, toSummary, toTracks } from '../osint_decode.js';

const fixture = fileURLToPath(new URL('../osint.mp', import.meta.url));
/** Fixture-based tests run only when a captured osint.mp snapshot is present (it is git-ignored). */
const withFixture = test.skipIf(!existsSync(fixture));

withFixture('decodeBuffer matches decodeFile for the same bytes', () => {
  assert.deepEqual(decodeBuffer(readFileSync(fixture)), decodeFile(fixture));
});

withFixture('toSummary produces the documented shape', () => {
  const summary = toSummary(decodeFile(fixture));
  assert.deepEqual(Object.keys(summary), ['at', 'seq', 'src', 'kinds', 'dr', 'count', 'tracks']);
  assert.equal(summary.count, summary.tracks.length);
  assert.ok(!Number.isNaN(Date.parse(summary.at)));
});

// --- heading triangles ---
const toRad = (d) => (d * Math.PI) / 180;
const offsetM = ([lng, lat], [clng, clat]) => [
  (lng - clng) * 111320 * Math.cos(toRad(clat)),
  (lat - clat) * 111320,
];
const bearingTo = (p, c) => {
  const [dx, dy] = offsetM(p, c);
  return ((Math.atan2(dx, dy) * 180) / Math.PI + 360) % 360;
};
const signedArea = (ring) => {
  let a = 0;
  for (let i = 0; i + 1 < ring.length; i++) a += ring[i][0] * ring[i + 1][1] - ring[i + 1][0] * ring[i][1];
  return a / 2;
};
const angDiff = (a, b) => Math.abs(((a - b + 540) % 360) - 180);

test('headingTriangle points east for heading 90', () => {
  const ring = headingTriangle(30, 50, 90);
  assert.equal(ring.length, 4);
  assert.deepEqual(ring[0], ring[3]);
  assert.ok(ring[0][0] > 30);
  assert.ok(Math.abs(ring[0][1] - 50) < 1e-5);
});

test('headingTriangle geometry: CCW, apex bearing, radius, symmetric base', () => {
  const c = [30, 50];
  for (const h of [0, 45, 231, 359]) {
    const ring = headingTriangle(c[0], c[1], h);
    assert.ok(signedArea(ring) > 0, `CCW for heading ${h}`);
    assert.ok(angDiff(bearingTo(ring[0], c), h) < 1, `apex bearing for ${h}`);
    assert.ok(angDiff(bearingTo(ring[1], c), h - 140) < 1);
    assert.ok(angDiff(bearingTo(ring[2], c), h + 140) < 1);
    for (const v of ring.slice(0, 3)) {
      const [dx, dy] = offsetM(v, c);
      assert.ok(Math.abs(Math.hypot(dx, dy) - 2000) < 1, `radius for ${h}`);
    }
  }
});

test('normalizeHeading', () => {
  assert.equal(normalizeHeading(231), 231);
  assert.equal(normalizeHeading(370), 10);
  assert.equal(normalizeHeading(-90), 270);
  assert.equal(normalizeHeading(null), null);
  assert.equal(normalizeHeading(undefined), null);
  assert.equal(normalizeHeading(NaN), null);
});

const synth = (heading) => ({
  id: 'x', kind: 'shahed', label: null, heading, updated: null, direction: null,
  lat: 50.45, lng: 30.52,
  path: [{ lat: 50, lng: 30, curve: 0 }],
  predicted: { lat: 50.5, lng: 30.6, eta: null },
});
const byRole = (fc, role) => fc.features.filter((f) => f.properties.role === role);

test('toGeoJSON: track with heading gets a triangle position and rotation', () => {
  const fc = toGeoJSON([synth(231)]);
  const [pos] = byRole(fc, 'position');
  assert.equal(pos.geometry.type, 'Polygon');
  assert.deepEqual(pos.geometry.coordinates, [headingTriangle(30.52, 50.45, 231)]);
  assert.equal(pos.properties.rotation, 231);
  assert.equal(pos.properties.heading, 231);
});

test('toGeoJSON: track without heading keeps a Point and null rotation', () => {
  const [pos] = byRole(toGeoJSON([synth(null)]), 'position');
  assert.equal(pos.geometry.type, 'Point');
  assert.deepEqual(pos.geometry.coordinates, [30.52, 50.45]);
  assert.equal(pos.properties.rotation, null);
});

test('toGeoJSON: path and predicted features are unchanged', () => {
  const fc = toGeoJSON([synth(90)]);
  const [path] = byRole(fc, 'path');
  const [pred] = byRole(fc, 'predicted');
  assert.equal(path.geometry.type, 'LineString');
  assert.deepEqual(path.geometry.coordinates.at(-1), [30.52, 50.45]);
  assert.equal(pred.geometry.type, 'Point');
  assert.deepEqual(pred.geometry.coordinates, [30.6, 50.5]);
});

withFixture('toGeoJSON on fixture: every position is a triangle with rotation === heading', () => {
  const positions = byRole(toGeoJSON(toTracks(decodeFile(fixture))), 'position');
  assert.ok(positions.length > 0);
  for (const f of positions) {
    assert.equal(f.geometry.type, 'Polygon');
    assert.equal(f.properties.rotation, f.properties.heading);
  }
});
