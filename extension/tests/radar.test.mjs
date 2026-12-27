import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseDistanceKm, readRadar, ClosingTracker, HOLD_MS, GAP_MS } from '../radar.js';

test('parses Ukrainian and English labels', () => {
  assert.equal(parseDistanceKm('12,3 км'), 12.3);
  assert.equal(parseDistanceKm('87.5 km'), 87.5);
  assert.equal(parseDistanceKm('40 км'), 40);
  assert.equal(parseDistanceKm(' 7,0 KM '), 7);
});

test('rejects anything that is not a distance', () => {
  for (const text of ['', '12,3', 'abc км', '12,3 m', '12,3 км!', null, undefined]) {
    assert.equal(parseDistanceKm(text), null, String(text));
  }
});

// Minimal fake DOM: elements with classes, attributes, parent links and a display flag.
function el(cls, { attrs = {}, hidden = false, display = true, text = '', parent = null } = {}) {
  const node = {
    cls, attrs, hidden, display, textContent: text, parentElement: parent,
    getAttribute: (name) => (name in attrs ? attrs[name] : null),
    matches: (sel) => sel === `.${cls}`,
    closest(sel) {
      for (let n = this; n; n = n.parentElement) if (sel === '[hidden]' ? n.hidden : n.matches(sel)) return n;
      return null;
    },
  };
  return node;
}
function page({ trigger, label } = {}) {
  return { querySelector: (sel) => ({ '.mapRadarTrigger': trigger, '.mapRadarOverlay__label': label })[sel] ?? null };
}
function overlay({ text = '12,3 км', groupDisplay = true } = {}) {
  const svg = el('mapRadarOverlay');
  const group = el('mapRadarOverlay__distance', { parent: svg, display: groupDisplay });
  return el('mapRadarOverlay__label', { parent: group, text });
}
const on = () => el('mapRadarTrigger', { attrs: { 'aria-pressed': 'true' } });
const opts = (extra = {}) => ({ isDisplayed: (n) => n.display, warn: () => {}, ...extra });

test('radar status: unavailable', () => {
  assert.deepEqual(readRadar(page(), opts()), { status: 'unavailable', km: null });
  const hiddenTrigger = el('mapRadarTrigger', { attrs: { 'aria-pressed': 'true' }, hidden: true });
  assert.equal(readRadar(page({ trigger: hiddenTrigger, label: overlay() }), opts()).status, 'unavailable');
  const inHiddenBar = el('mapRadarTrigger', { attrs: { 'aria-pressed': 'true' }, parent: el('bar', { hidden: true }) });
  assert.equal(readRadar(page({ trigger: inHiddenBar, label: overlay() }), opts()).status, 'unavailable');
});

test('radar status: off', () => {
  const off = el('mapRadarTrigger', { attrs: { 'aria-pressed': 'false' } });
  assert.deepEqual(readRadar(page({ trigger: off, label: overlay() }), opts()), { status: 'off', km: null });
});

test('radar status: paused while the tab is hidden', () => {
  assert.deepEqual(readRadar(page({ trigger: on(), label: overlay() }), opts({ hidden: true })), { status: 'paused', km: null });
});

test('radar status: no target', () => {
  assert.equal(readRadar(page({ trigger: on() }), opts()).status, 'no target');
  assert.equal(readRadar(page({ trigger: on(), label: overlay({ groupDisplay: false }) }), opts()).status, 'no target');
  const warned = [];
  const bad = overlay({ text: '12 миль' });
  assert.equal(readRadar(page({ trigger: on(), label: bad }), opts({ warn: (t) => warned.push(t) })).status, 'no target');
  readRadar(page({ trigger: on(), label: bad }), opts({ warn: (t) => warned.push(t) }));
  assert.deepEqual(warned, ['12 миль'], 'warns once per distinct text');
});

test('radar status: tracking', () => {
  assert.deepEqual(readRadar(page({ trigger: on(), label: overlay({ text: '38,5 км' }) }), opts()), { status: 'tracking', km: 38.5 });
});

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
