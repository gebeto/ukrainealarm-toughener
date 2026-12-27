// Runs content.js against a fake map page: real radar.js and assess.js, stubbed UI and music.
import { test } from 'node:test';
import assert from 'node:assert/strict';

const STUBS = {
  'ui.js': `export const log = { updates: [], handlers: null };
    export function createControl(h) { log.handlers = h; return { update: (s) => log.updates.push(s), setPlaying() {}, setVolume() {}, destroy() {} }; }`,
  'intensity-music.js': `export const log = { intensity: [] };
    export class IntensityMusic { constructor() {} setIntensity(x) { log.intensity.push(x); } setVolume() {} async start() {} stop() {} }`,
};
const url = (path) => (STUBS[path] ? `data:text/javascript,${encodeURIComponent(STUBS[path])}` : new URL(`../${path}`, import.meta.url).href);

// Fake page --------------------------------------------------------------------------
function element(cls, { attrs = {}, parent = null, text = '' } = {}) {
  return {
    cls, attrs, parentElement: parent, hidden: false, display: true, textContent: text, clicks: 0,
    getAttribute(name) { return name in this.attrs ? this.attrs[name] : null; },
    matches(sel) { return sel === `.${this.cls}`; },
    closest(sel) { for (let n = this; n; n = n.parentElement) if (sel === '[hidden]' ? n.hidden : n.matches(sel)) return n; return null; },
    click() { this.clicks++; },
  };
}
const trigger = element('mapRadarTrigger', { attrs: { 'aria-pressed': 'false' } });
const svg = element('mapRadarOverlay');
const label = element('mapRadarOverlay__label', { parent: element('mapRadarOverlay__distance', { parent: svg }) });
let overlayShown = false;
const timers = [];
const observers = [];
const removed = [];

globalThis.document = {
  hidden: false,
  body: {},
  defaultView: { getComputedStyle: (el) => ({ display: el.display ? 'inline' : 'none' }) },
  querySelector(sel) {
    if (sel === '.mapRadarTrigger') return trigger;
    if (sel === '.mapRadarOverlay') return overlayShown ? svg : null;
    if (sel === '.mapRadarOverlay__label') return overlayShown ? label : null;
    return null;
  },
  addEventListener() {},
};
for (const el of [trigger, svg, label, label.parentElement]) el.ownerDocument = document;
globalThis.MutationObserver = class { constructor(fn) { this.fn = fn; observers.push(this); } observe() {} disconnect() {} };
globalThis.setInterval = (fn) => timers.push(fn);
const store = { enabled: true, volume: 0.6, manualLocation: { lat: 50, lng: 30 } };
globalThis.chrome = {
  runtime: { getURL: url },
  storage: {
    local: {
      get: async (defaults) => ({ ...defaults, ...Object.fromEntries(Object.keys(defaults).filter((k) => k in store).map((k) => [k, store[k]])) }),
      set: async (o) => Object.assign(store, o),
      remove: async (k) => { removed.push(k); delete store[k]; },
    },
    onChanged: { addListener() {} },
  },
};

const tick = () => timers.forEach((fn) => fn());
let now = 1_000_000;
Date.now = () => now;
const radar = (km) => { overlayShown = true; label.textContent = `${String(km).replace('.', ',')} км`; };

await import(new URL('../content.js', import.meta.url).href);
await new Promise((r) => setTimeout(r, 50));
const ui = (await import(url('ui.js'))).log;
const music = (await import(url('intensity-music.js'))).log;
const lastState = () => ui.updates.at(-1);

test('removes the legacy manual location on load', () => {
  assert.deepEqual(removed, ['manualLocation']);
  assert.equal('manualLocation' in store, false);
});

test('radar off: status off, Enable radar clicks the trigger once', () => {
  tick();
  assert.equal(lastState().radar, 'off');
  ui.handlers.onEnableRadar();
  assert.equal(trigger.clicks, 1);
});

test('Enable radar does nothing when the radar is on or unavailable', () => {
  trigger.attrs['aria-pressed'] = 'true';
  ui.handlers.onEnableRadar();
  trigger.attrs['aria-pressed'] = 'false';
  trigger.hidden = true;
  ui.handlers.onEnableRadar();
  tick();
  assert.equal(lastState().radar, 'unavailable');
  assert.equal(trigger.clicks, 1);
  trigger.hidden = false;
});

test('radar on: tracks the distance and rises only while closing', async () => {
  trigger.attrs['aria-pressed'] = 'true';
  tick();
  assert.equal(lastState().radar, 'no target');
  await ui.handlers.onStart();
  radar(100); tick();
  assert.deepEqual({ ...lastState() }, { radar: 'tracking', km: 100, approaching: false, intensity: 0 });
  now += 1000; radar(98.5); tick();
  assert.equal(lastState().approaching, true);
  assert.ok(lastState().intensity > 0);
  assert.equal(music.intensity.at(-1), lastState().intensity, 'music follows the intensity');
  const closing = lastState().intensity;
  now += 1000; radar(100); tick();
  assert.equal(lastState().approaching, false);
  const easing = lastState().intensity;
  assert.ok(easing > 0 && easing < closing, `eases down from ${closing}, got ${easing}`);
  assert.equal(music.intensity.at(-1), easing, 'music follows the decay');
});

test('not closing: intensity keeps easing down and reaches 0 after 50 s', () => {
  let previous = lastState().intensity;
  for (let t = 0; t < 51_000; t += 500) {
    now += 500; radar(100); tick();
    assert.equal(lastState().approaching, false);
    assert.ok(lastState().intensity <= previous, 'never rises while not closing');
    previous = lastState().intensity;
  }
  assert.equal(lastState().intensity, 0);
  assert.equal(music.intensity.at(-1), 0);
});

test('sample with no distance shows intensity 0', () => {
  now += 500; radar(98.5); tick();
  now += 500; radar(97); tick();
  assert.ok(lastState().intensity > 0);
  overlayShown = false; tick();
  assert.equal(lastState().radar, 'no target');
  assert.equal(lastState().intensity, 0);
  assert.equal(music.intensity.at(-1), 0);
});

test('page mutations that add the overlay sample immediately', () => {
  overlayShown = false; tick();
  const before = ui.updates.length;
  radar(42);
  observers.forEach((o) => o.fn([]));
  assert.ok(ui.updates.length > before);
  assert.equal(lastState().km, 42);
});

test('tab hidden: paused, intensity 0, approaching carried through a short pause', () => {
  const { approaching } = lastState();
  document.hidden = true; tick();
  assert.deepEqual({ ...lastState() }, { radar: 'paused', km: null, approaching, intensity: 0 });
  document.hidden = false;
});
