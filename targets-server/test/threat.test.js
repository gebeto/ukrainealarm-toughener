import { test } from 'node:test';
import assert from 'node:assert/strict';
import { intensityFor, nextThreat } from '../../extension/assess.js';
import { ClosingTracker } from '../../extension/radar.js';
import {
  angleDiff, bearingDeg, createThreatModel, describe, distanceKm, headingAtUser, HEADING_CONE_DEG,
} from '../public/threat.js';

const KYIV = { lat: 50.45, lng: 30.52 };
const near = (actual, expected, tol, msg) => assert.ok(Math.abs(actual - expected) <= tol, `${msg ?? ''} ${actual} ≉ ${expected}`);

/** Point `km` from `from` along compass `bearing` (test helper). */
function destination(from, km, bearing) {
  const R = 6371, rad = Math.PI / 180, δ = km / R, θ = bearing * rad, φ1 = from.lat * rad, λ1 = from.lng * rad;
  const φ2 = Math.asin(Math.sin(φ1) * Math.cos(δ) + Math.cos(φ1) * Math.sin(δ) * Math.cos(θ));
  const λ2 = λ1 + Math.atan2(Math.sin(θ) * Math.sin(δ) * Math.cos(φ1), Math.cos(δ) - Math.sin(φ1) * Math.sin(φ2));
  return { lat: φ2 / rad, lng: λ2 / rad };
}

const T0 = Date.parse('2026-12-29T22:00:00Z');
const iso = (ms) => new Date(ms).toISOString();
/** Track `km` north of the user, with heading pointing south (at the user) when `toward`, east (past) otherwise. */
function track(id, km, { at = T0, heading = null, user = KYIV, bearingFromUser = 0 } = {}) {
  return { id, ...destination(user, km, bearingFromUser), heading, updated: iso(at) };
}
const model = (user = KYIV) => {
  const m = createThreatModel({ nextThreat, ClosingTracker });
  m.setUser(user);
  return m;
};
const byId = (result, id) => result.targets.find((t) => t.track.id === id);

// ---- 2.1 geometry ---------------------------------------------------------------------------

test('distance: target due east of Kyiv is ~70.9 km', () => {
  near(distanceKm(KYIV, { lat: 50.45, lng: 31.52 }), 70.9, 0.5);
});

test('distance: same point is 0 km', () => {
  assert.equal(distanceKm(KYIV, { ...KYIV }), 0);
});

test('distance: non-finite coordinates give no distance', () => {
  assert.equal(distanceKm(KYIV, { lat: null, lng: 30 }), null);
  assert.equal(distanceKm(KYIV, { lat: 50, lng: NaN }), null);
  assert.equal(distanceKm(KYIV, { lat: 50 }), null);
  assert.equal(distanceKm(null, KYIV), null);
});

test('bearing: user due west of target is ~270°', () => {
  near(bearingDeg({ lat: 50.45, lng: 31.52 }, KYIV), 270, 1);
});

test('bearing: user due north of target is 0°, always in [0, 360)', () => {
  const b = bearingDeg({ lat: 50, lng: 30 }, { lat: 51, lng: 30 });
  assert.ok(b >= 0 && b < 360);
  near(Math.min(b, 360 - b), 0, 1);
});

test('heading cone: 260 and 300 hit, 310 misses for bearing 270', () => {
  assert.equal(HEADING_CONE_DEG, 30);
  assert.equal(headingAtUser(260, 270), true);
  assert.equal(headingAtUser(300, 270), true);
  assert.equal(headingAtUser(310, 270), false);
});

test('heading cone wraps around north', () => {
  assert.equal(angleDiff(350, 10), 20);
  assert.equal(angleDiff(10, 350), 20);
  assert.equal(headingAtUser(10, 350), true);
});

test('null heading never points at the user', () => {
  assert.equal(headingAtUser(null, 270), false);
  assert.equal(headingAtUser(undefined, 270), false);
});

// ---- 2.2 per-target state -------------------------------------------------------------------

test('distance drop 100 → 98.5 km over 60 s is falling; first sighting is not', () => {
  const m = model();
  const first = m.assess([track('a', 100)], T0);
  assert.equal(byId(first, 'a').approaching, false);
  const second = m.assess([track('a', 98.5, { at: T0 + 60_000 })], T0 + 60_000);
  assert.equal(byId(second, 'a').approaching, true);
});

test('repeated snapshots of the same update do not change closing state', () => {
  const m = model();
  m.assess([track('a', 100)], T0);
  // Same `updated`, distance reported differently: must be ignored.
  const again = m.assess([{ ...track('a', 98), updated: iso(T0) }], T0 + 10_000);
  assert.equal(byId(again, 'a').approaching, false);
  m.assess([track('a', 98.5, { at: T0 + 60_000 })], T0 + 60_000);
  for (let i = 1; i <= 5; i++) {
    const r = m.assess([track('a', 98.5, { at: T0 + 60_000 })], T0 + 60_000 + i * 10_000);
    assert.equal(byId(r, 'a').approaching, true, `poll ${i}`);
  }
});

test('closing stops when the next update 60 s later is less than 1 km nearer', () => {
  const m = model();
  m.assess([track('a', 100)], T0);
  m.assess([track('a', 98.5, { at: T0 + 60_000 })], T0 + 60_000);
  const r = m.assess([track('a', 98.0, { at: T0 + 120_000 })], T0 + 120_000);
  assert.equal(byId(r, 'a').approaching, false);
});

test('a user move restarts closing state; small jitter does not', () => {
  const m = model();
  m.assess([track('a', 100)], T0);
  // User moves 5 km north: the track is now ~95 km away, which must not count as closing.
  m.setUser(destination(KYIV, 5, 0));
  const r1 = m.assess([track('a', 100, { at: T0 + 60_000 })], T0 + 60_000);
  assert.equal(byId(r1, 'a').approaching, false);
  // Further real closing is detected again from the next update.
  const moved = destination(KYIV, 5, 0);
  const r2 = m.assess([track('a', 98.5, { at: T0 + 120_000 })], T0 + 120_000);
  assert.ok(byId(r2, 'a').km < 95);
  assert.equal(byId(r2, 'a').approaching, true);

  // Jitter of 0.2 km keeps a running closing state.
  m.setUser(destination(moved, 0.2, 90));
  const r3 = m.assess([track('a', 98.5, { at: T0 + 120_000 })], T0 + 125_000);
  assert.equal(byId(r3, 'a').approaching, true);
});

test('heading only: first sighting pointing at the user is approaching', () => {
  const r = model().assess([track('a', 120, { heading: 180 })], T0);
  assert.equal(byId(r, 'a').headingAtUser, true);
  assert.equal(byId(r, 'a').approaching, true);
});

test('distance only: no heading but falling distance is approaching', () => {
  const m = model();
  m.assess([track('a', 100)], T0);
  const r = m.assess([track('a', 98.5, { at: T0 + 60_000 })], T0 + 60_000);
  assert.equal(byId(r, 'a').headingAtUser, false);
  assert.equal(byId(r, 'a').approaching, true);
});

test('neither: heading away and distance not falling is not approaching', () => {
  const r = model().assess([track('a', 120, { heading: 0 })], T0);
  assert.equal(byId(r, 'a').approaching, false);
  assert.equal(byId(r, 'a').intensity, 0);
});

test('approaching target at 165 km gets the extension intensity for 165 km', () => {
  const r = model().assess([track('a', 165, { heading: 180 })], T0);
  near(byId(r, 'a').intensity, intensityFor(165), 1e-3);
  near(byId(r, 'a').intensity, intensityFor(byId(r, 'a').km), 1e-12);
});

test('target passing at 15 km gets full intensity', () => {
  const r = model().assess([track('a', 15, { heading: 90 })], T0);
  assert.equal(byId(r, 'a').approaching, false);
  assert.equal(byId(r, 'a').intensity, 1);
});

test('target turning away eases 0.9 → 0.88 after 1 s at 25 km', () => {
  // ((300 - km) / 270) ** 1.5 = 0.9 at km ≈ 48.3: a target there heading at the user holds 0.9.
  const km90 = 300 - 270 * 0.9 ** (2 / 3);
  const m = model();
  const first = m.assess([track('a', km90, { heading: 180 })], T0);
  near(byId(first, 'a').intensity, 0.9, 1e-3);
  // One second later the user is 25 km from the target (moved toward it) and the target turned away.
  const target = destination(KYIV, km90, 0);
  m.setUser(destination(target, 25, 180));
  const r = m.assess([{ ...track('a', km90), heading: 90 }], T0 + 1000);
  near(byId(r, 'a').km, 25, 0.1);
  assert.equal(byId(r, 'a').approaching, false);
  near(byId(r, 'a').intensity, byId(first, 'a').intensity - 0.02, 1e-9);
});

test('new target at 50 km not approaching starts at 0', () => {
  const r = model().assess([track('a', 50, { heading: 90 })], T0);
  assert.equal(byId(r, 'a').intensity, 0);
  assert.equal(r.intensity, 0);
  assert.equal(r.driving, null);
});

test('several targets: 60 km approaching drives over a new 40 km one', () => {
  const r = model().assess([
    track('far', 60, { heading: 180 }),
    track('near', 40, { heading: 90, bearingFromUser: 90 }),
  ], T0);
  near(r.intensity, intensityFor(byId(r, 'far').km), 1e-12);
  assert.equal(r.driving.track.id, 'far');
  assert.deepEqual(r.targets.map((t) => t.track.id), ['near', 'far']);
});

test('far approaching target behind a near passing one still counts', () => {
  const r = model().assess([
    track('pass', 50, { heading: 90 }),
    track('come', 90, { heading: 0, bearingFromUser: 180 }),
  ], T0);
  assert.ok(r.intensity >= intensityFor(90) - 1e-3);
  assert.equal(r.driving.track.id, 'come');
});

test('ties go to the nearest target', () => {
  const r = model().assess([
    track('b', 18, { heading: 90, bearingFromUser: 90 }),
    track('a', 10, { heading: 90 }),
  ], T0);
  assert.equal(r.intensity, 1);
  assert.equal(r.driving.track.id, 'a');
});

test('a target leaving the feed no longer contributes, and its state is forgotten', () => {
  const m = model();
  const r1 = m.assess([track('a', 40, { heading: 180 }), track('b', 200, { heading: 90 })], T0);
  assert.equal(r1.driving.track.id, 'a');
  const r2 = m.assess([track('b', 200, { heading: 90 })], T0 + 10_000);
  assert.equal(r2.intensity, 0);
  assert.equal(r2.driving, null);
  // Reappearing, not approaching: starts calm instead of resuming the old held value.
  const r3 = m.assess([track('a', 40, { heading: 90 })], T0 + 20_000);
  assert.equal(byId(r3, 'a').intensity, 0);
});

test('no user position: intensity 0 and no distances', () => {
  const m = createThreatModel({ nextThreat, ClosingTracker });
  const r = m.assess([track('a', 10, { heading: 180 }), track('b', 40, { heading: 180 })], T0);
  assert.equal(r.intensity, 0);
  assert.equal(r.driving, null);
  assert.ok(r.targets.every((t) => t.km === null && t.intensity === 0));
});

test('tracks without coordinates get no distance and no intensity', () => {
  const r = model().assess([{ id: 'x', lat: null, lng: 30, heading: 180, updated: iso(T0) }, track('a', 40, { heading: 180 })], T0);
  assert.equal(byId(r, 'x').km, null);
  assert.equal(byId(r, 'x').intensity, 0);
  assert.equal(r.driving.track.id, 'a');
  assert.equal(r.targets.at(-1).track.id, 'x');
});

// ---- 2.3 status line ------------------------------------------------------------------------

test('status: approaching driving target', () => {
  assert.equal(
    describe({ hasUser: true, count: 5, approachingCount: 2, driving: { km: 38.2, approaching: true }, intensity: 0.72 }),
    '38 km · toward you · 2 toward you · 72%',
  );
});

test('status: driving target not approaching', () => {
  assert.equal(
    describe({ hasUser: true, count: 3, approachingCount: 0, driving: { km: 15, approaching: false }, intensity: 1 }),
    '15 km · not toward you · none toward you · 100%',
  );
});

test('status: quiet skies shows target count and 0%', () => {
  assert.equal(describe({ hasUser: true, count: 5, approachingCount: 0, driving: null, intensity: 0 }), '5 targets · none toward you · 0%');
  assert.equal(describe({ hasUser: true, count: 1, approachingCount: 0, driving: null, intensity: 0 }), '1 target · none toward you · 0%');
});

test('status: no location yet', () => {
  assert.equal(describe({ hasUser: false, count: 4 }), 'Location needed: allow access or click the map');
});

test('status: feed unreachable keeps last targets', () => {
  const s = describe({ hasUser: true, feed: 'unreachable', count: 2, approachingCount: 1, driving: { km: 80, approaching: true }, intensity: 0.5 });
  assert.equal(s, 'Feed unreachable · retrying · 80 km · toward you · 1 toward you · 50%');
});

test('status: feed unavailable', () => {
  assert.equal(describe({ hasUser: true, feed: 'unavailable', count: 0 }), 'Feed unavailable · retrying · 0%');
});
