#!/usr/bin/env node
// Decoder for alerts.in.ua `v4/tracks/osint.mp` snapshots.
// Container: MessagePack. Coordinates are masked (when `ob === 1`) with a
// xorshift32 keystream seeded by FNV-1a(SECRET + trackId, at ^ rotl(n, 7)).
import { readFileSync } from 'node:fs';
import { decode } from '@msgpack/msgpack';

export const SECRET = '69a01e9e69a01e9e';

export function fnv1a32(str, seed = 0x811c9dc5) {
  let h = seed >>> 0;
  for (let i = 0; i < str.length; i++) {
    h = (h ^ str.charCodeAt(i)) >>> 0;
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h;
}

export function xorshift32(state) {
  let x = state.x;
  x ^= x << 13;
  x ^= x >>> 17;
  x ^= x << 5;
  state.x = x >>> 0;
  return state.x;
}

export function unmask(state, v) {
  return ((v - (xorshift32(state) & 0xffffff) + 0x1000000) & 0xffffff) - 0x800000;
}

function rowSeed(at, n, id) {
  n >>>= 0;
  const seed = (0x811c9dc5 ^ (at >>> 0) ^ ((n << 7) | (n >>> 25))) >>> 0;
  return fnv1a32(SECRET + id, seed) || 1;
}

/** Returns a copy of `doc` with all rows in `t` de-obfuscated (values still ×1000). */
export function deobfuscate(doc) {
  if (!doc || doc.ob !== 1 || !Array.isArray(doc.t)) return doc;
  const at = doc.at;
  const t = doc.t.map((row) => {
    const st = { x: rowSeed(at, doc.n, row[0]) };
    const r = row.slice();
    r[8] = unmask(st, row[8]);
    r[9] = unmask(st, row[9]);
    r[10] = row[10] ? [unmask(st, row[10][0]), unmask(st, row[10][1]), row[10][2] + at] : null;
    r[11] = (row[11] || []).map((v) => unmask(st, v));
    r[12] = row[12] ? [row[12][0] + at, row[12][1] + at] : null;
    return r;
  });
  return { ...doc, ob: 0, t };
}

const iso = (s) => (s == null ? null : new Date(s * 1000).toISOString());
const deg = (v) => (v == null ? null : v / 1000);

/** Maps de-obfuscated positional rows to named objects (degrees, ISO times). */
export function toTracks(doc) {
  return doc.t.map((r) => {
    const path = [];
    for (let i = 0; i + 2 < r[11].length; i += 3) {
      path.push({ lat: deg(r[11][i]), lng: deg(r[11][i + 1]), curve: r[11][i + 2] / 1000 });
    }
    return {
      id: r[0],
      kindFlag: r[1],
      kind: r[2],
      heading: r[4],
      firstSeen: iso(r[5]),
      updated: iso(r[6]),
      stale: r[7],
      lat: deg(r[8]),
      lng: deg(r[9]),
      predicted: r[10] ? { lat: deg(r[10][0]), lng: deg(r[10][1]), eta: iso(r[10][2]) } : null,
      path,
      window: r[12] ? r[12].map(iso) : null,
      distance: r[14],
      confidence: r[16],
      places: r[17],
      regionId: r[18],
      direction: r[19],
      label: r[21],
      target: r[22] ? { lat: deg(r[22][0]), lng: deg(r[22][1]), name: r[22][2] } : null,
    };
  });
}

/** Compass heading normalised to [0, 360), or null when not a finite number. */
export function normalizeHeading(h) {
  if (typeof h !== 'number' || !Number.isFinite(h)) return null;
  return ((h % 360) + 360) % 360;
}

const M_PER_DEG = 111320;
const round6 = (v) => Math.round(v * 1e6) / 1e6;

/**
 * Closed, counter-clockwise triangle ring centred on (lng, lat) whose apex points
 * along `heading` (compass degrees). Vertices are `radiusM` metres from the centre,
 * at bearings h, h−140° and h+140° (equirectangular approximation).
 */
export function headingTriangle(lng, lat, heading, radiusM = 2000) {
  const cosLat = Math.cos((lat * Math.PI) / 180);
  const at = (bearing) => {
    const b = (bearing * Math.PI) / 180;
    return [
      round6(lng + (radiusM * Math.sin(b)) / (M_PER_DEG * cosLat)),
      round6(lat + (radiusM * Math.cos(b)) / M_PER_DEG),
    ];
  };
  const apex = at(heading);
  return [apex, at(heading - 140), at(heading + 140), apex.slice()];
}

export function toGeoJSON(tracks) {
  const features = [];
  for (const t of tracks) {
    const props = { id: t.id, kind: t.kind, label: t.label, heading: t.heading, updated: t.updated, direction: t.direction };
    const rotation = normalizeHeading(t.heading);
    const geometry = rotation == null
      ? { type: 'Point', coordinates: [t.lng, t.lat] }
      : { type: 'Polygon', coordinates: [headingTriangle(t.lng, t.lat, rotation)] };
    features.push({ type: 'Feature', properties: { ...props, role: 'position', rotation }, geometry });
    if (t.path.length) {
      features.push({
        type: 'Feature',
        properties: { ...props, role: 'path' },
        geometry: { type: 'LineString', coordinates: [...t.path.map((p) => [p.lng, p.lat]), [t.lng, t.lat]] },
      });
    }
    if (t.predicted) {
      features.push({
        type: 'Feature',
        properties: { ...props, role: 'predicted', eta: t.predicted.eta },
        geometry: { type: 'Point', coordinates: [t.predicted.lng, t.predicted.lat] },
      });
    }
  }
  return { type: 'FeatureCollection', features };
}

/** Decodes raw `osint.mp` bytes (MessagePack) and de-obfuscates them. */
export function decodeBuffer(bytes) {
  return deobfuscate(decode(bytes));
}

export function decodeFile(path) {
  return decodeBuffer(readFileSync(path));
}

/** Builds the JSON summary served by the CLI and the proxy server. */
export function toSummary(doc) {
  const tracks = toTracks(doc);
  return { at: iso(doc.at), seq: doc.s, src: doc.src, kinds: doc.k, dr: doc.dr, count: tracks.length, tracks };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const file = process.argv[2] || 'osint.mp';
  const doc = decodeFile(file);
  const out = process.argv.includes('--geojson') ? toGeoJSON(toTracks(doc)) : toSummary(doc);
  console.log(JSON.stringify(out, null, 2));
}
