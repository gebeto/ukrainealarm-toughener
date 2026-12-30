import { test } from 'bun:test';
import assert from 'node:assert/strict';
import { describe } from '../src/ui.js';

test('approaching target shows distance, closing and intensity', () => {
  const { text, warn } = describe({ radar: 'tracking', km: 120.4, approaching: true, intensity: 0.35 });
  assert.equal(text, 'Radar · 120 km · closing · 35%');
  assert.equal(warn, false);
});

test('target not approaching shows distance and 0%', () => {
  assert.equal(describe({ radar: 'tracking', km: 25, approaching: false, intensity: 0 }).text, 'Radar · 25 km · not closing · 0%');
});

test('radar on without a target', () => {
  assert.equal(describe({ radar: 'no target', km: null, approaching: false, intensity: 0 }).text, 'Radar on · no target · 0%');
});

test('radar off, paused and unavailable', () => {
  assert.match(describe({ radar: 'off', intensity: 0 }).text, /Radar off/);
  assert.match(describe({ radar: 'paused', intensity: 0 }).text, /paused while the tab is hidden/);
  const unavailable = describe({ radar: 'unavailable', intensity: 0 });
  assert.match(unavailable.text, /Radar unavailable.*Diia/);
  assert.equal(unavailable.warn, true);
});
