import { test } from 'bun:test';
import assert from 'node:assert/strict';
import { ClosingTracker, HOLD_MS, GAP_MS } from '../closing.js';

/** Feed readings one second apart; returns the approaching state after each. */
function run(tracker, readings, start = 0, step = 1000) {
  return readings.map((km, i) => tracker.update(km, start + i * step));
}

test('closing: first reading is not approaching', () => {
  assert.deepEqual(run(new ClosingTracker(), [120]), [false]);
});

test('closing: 120 → 119 km is approaching', () => {
  assert.deepEqual(run(new ClosingTracker(), [120, 119.6, 119]), [false, false, true]);
});

test('closing: sub-kilometer jitter changes nothing', () => {
  const t = new ClosingTracker();
  assert.deepEqual(run(t, [80.0, 80.6, 80.0, 80.6, 80.2]), [false, false, false, false, false]);
  const closing = new ClosingTracker();
  run(closing, [81, 80]);
  assert.deepEqual(run(closing, [80.6, 80.0, 80.6], 2000), [true, true, true]);
});

test('closing: turning away from a low of 50 km to 51 km stops it', () => {
  const t = new ClosingTracker();
  assert.deepEqual(run(t, [52, 51, 50, 50.5, 51]), [false, true, true, true, false]);
});

test('closing: holding distance for 60 s stops it, a new drop re-arms it', () => {
  const t = new ClosingTracker();
  t.update(60, 0);
  assert.equal(t.update(59, 1000), true);
  assert.equal(t.update(58.5, 1000 + HOLD_MS - 1), true);
  assert.equal(t.update(58.4, 1000 + HOLD_MS), false);
  assert.equal(t.update(57.9, 1000 + HOLD_MS + 1000), true);
});

test('closing: radar switching to a nearer target counts as approaching', () => {
  assert.deepEqual(run(new ClosingTracker(), [140, 90]), [false, true]);
});

test('closing: a gap longer than GAP_MS resets the tracker', () => {
  const t = new ClosingTracker();
  assert.deepEqual(run(t, [100, 98]), [false, true]);
  t.update(null, 2000);
  assert.equal(t.update(null, 2000 + GAP_MS + 1), false);
  assert.equal(t.update(97, 2000 + GAP_MS + 1000), false, 'first reading after a long gap');
});

test('closing: a 1 s gap keeps the target approaching', () => {
  const t = new ClosingTracker();
  assert.deepEqual(run(t, [100, 98]), [false, true]);
  assert.equal(t.update(null, 2000), true);
  assert.equal(t.update(98.5, 3000), true, 'distance back within 1 km of the low');
});

test('closing: a drop measured across a 2 s gap counts', () => {
  const t = new ClosingTracker();
  assert.deepEqual(run(t, [100, null, null, 99]), [false, false, false, true]);
});
