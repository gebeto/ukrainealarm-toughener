import { test } from 'node:test';
import assert from 'node:assert/strict';
import { intensityFor, threatFor, NEAR_KM, FAR_KM, FLOOR_KM } from '../assess.js';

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
