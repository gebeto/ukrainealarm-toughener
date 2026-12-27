import { test } from 'node:test';
import assert from 'node:assert/strict';
import { intensityFor, threatFor, nextThreat, NEAR_KM, FAR_KM, FLOOR_KM, DECAY_PER_S } from '../assess.js';

test('close target gives full intensity', () => {
  assert.equal(threatFor({ km: 20, approaching: true }), 1);
  assert.equal(intensityFor(NEAR_KM), 1);
});

test('far target gives zero intensity', () => {
  assert.equal(threatFor({ km: FAR_KM, approaching: true }), 0);
  assert.equal(threatFor({ km: 450, approaching: true }), 0);
});

test('mid-range target is between 0 and 1 and rises as distance falls', () => {
  const at165 = threatFor({ km: 165, approaching: true });
  assert.ok(at165 > 0 && at165 < 1, `got ${at165}`);
  assert.ok(at165 > threatFor({ km: 200, approaching: true }));
  let previous = -1;
  for (let km = FAR_KM; km >= 0; km -= 5) {
    const x = intensityFor(km);
    assert.ok(x >= previous, `not monotonic at ${km} km`);
    previous = x;
  }
});

test('close target that is not approaching gives zero', () => {
  assert.equal(threatFor({ km: 25, approaching: false }), 0);
});

test('very close target gives full intensity even when not approaching', () => {
  assert.equal(threatFor({ km: 10, approaching: false }), 1);
  assert.equal(threatFor({ km: FLOOR_KM, approaching: false }), 1);
  assert.equal(threatFor({ km: 20, approaching: false }), 1, 'boundary is inclusive');
});

test('no radar distance gives zero', () => {
  assert.equal(threatFor({ km: null, approaching: true }), 0);
  assert.equal(threatFor({ km: null, approaching: false }), 0);
});

// nextThreat: decay after approach stops ------------------------------------------------
const GAP = { gapMs: 3000 };
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-9, `expected ${expected}, got ${actual}`);
/** Steps nextThreat with not-approaching readings every stepMs for totalMs, starting from held. */
function decay(held, km, totalMs, stepMs = 500) {
  for (let t = stepMs; t <= totalMs; t += stepMs) held = nextThreat({ km, approaching: false }, held, held.at + stepMs, GAP);
  return held;
}

test('decay rate is 0.02 per second', () => {
  assert.equal(DECAY_PER_S, 0.02);
});

test('steady decay near the user: 0.98 after 1 s, 0.8 after 10 s', () => {
  const start = nextThreat({ km: 25, approaching: true }, null, 0, GAP);
  assert.equal(start.intensity, 1);
  near(decay(start, 25, 1000).intensity, 0.98);
  near(decay(start, 28, 10_000).intensity, 0.8);
  near(nextThreat({ km: 25, approaching: false }, { intensity: 0.9, at: 0 }, 1000, GAP).intensity, 0.88);
});

test('decay reaches calm after 50 s and stays there', () => {
  const start = { intensity: 1, at: 0 };
  near(decay(start, 25, 50_000).intensity, 0);
  assert.equal(decay(start, 25, 60_000).intensity, 0);
});

test('fast retreat is capped by the distance', () => {
  const held = { intensity: 0.9, at: 0 };
  const r = nextThreat({ km: 200, approaching: false }, held, 500, GAP);
  assert.ok(r.intensity <= intensityFor(200), `got ${r.intensity}`);
  near(r.intensity, intensityFor(200));
});

test('approaching again uses the distance', () => {
  const r = nextThreat({ km: 60, approaching: true }, { intensity: 0.2, at: 0 }, 500, GAP);
  assert.equal(r.intensity, intensityFor(60));
  assert.equal(r.at, 500);
});

test('new target not approaching starts at 0', () => {
  assert.equal(nextThreat({ km: 25, approaching: false }, null, 0, GAP).intensity, 0);
  assert.equal(nextThreat({ km: 25, approaching: false }, { intensity: 0.8, at: 0 }, 3001, GAP).intensity, 0);
});

test('short gap does not reset the decay', () => {
  near(nextThreat({ km: 25, approaching: false }, { intensity: 0.6, at: 0 }, 3000, GAP).intensity, 0.54);
});

test('within 20 km stays at full intensity', () => {
  for (const km of [10, FLOOR_KM]) {
    assert.equal(nextThreat({ km, approaching: false }, null, 0, GAP).intensity, 1);
    assert.equal(nextThreat({ km, approaching: false }, { intensity: 0.3, at: 0 }, 1000, GAP).intensity, 1);
  }
});
