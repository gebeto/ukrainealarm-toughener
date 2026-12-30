import { test } from 'bun:test';
import assert from 'node:assert/strict';
import { parseDistanceKm, readRadar } from '../src/radar.js';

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
