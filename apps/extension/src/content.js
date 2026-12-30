// Runs in the extension's isolated world on the alarm map. Reads the map's own proximity radar
// (its on/off state and distance label), decides whether the target is closing in, and drives
// the music and on-page control.
// Built into one classic script (dist/content.js) by build.ts: manifest content scripts cannot be modules.
import { nextThreat } from '@air-tough/threat-core/assess.js';
import { IntensityMusic } from '@air-tough/threat-core/intensity-music.js';
import { readRadar, ClosingTracker, SELECTORS, GAP_MS } from './radar.js';
import { createControl } from './ui.js';

(async () => {
  'use strict';

  const SAMPLE_MS = 500;
  const DEFAULTS = { enabled: true, volume: 0.6 };

  // The extension no longer keeps a location of its own; drop the old setting.
  chrome.storage.local.remove('manualLocation');

  let settings = { ...DEFAULTS, ...(await chrome.storage.local.get(DEFAULTS)) };
  const tracker = new ClosingTracker();
  let ui = null;
  let music = null;
  let playing = false;
  let current = 0;
  /** Last threat computed from a radar distance, so it can ease down after the target stops closing. */
  let held = null;
  let last = { radar: 'unavailable', km: null, approaching: false, intensity: 0 };

  // Radar ------------------------------------------------------------------------
  function sample() {
    if (!settings.enabled) return;
    const now = Date.now();
    const { status, km } = readRadar(document, { hidden: document.hidden });
    const approaching = tracker.update(status === 'tracking' ? km : null, now);
    let intensity = 0;
    if (status === 'tracking' && km != null) {
      held = nextThreat({ km, approaching }, held, now, { gapMs: GAP_MS });
      intensity = held.intensity;
    }
    last = { radar: status, km, approaching, intensity };
    ui?.update(last);
    if (music && playing && intensity !== current) {
      music.setIntensity(intensity, { glide: intensity > current ? 1.5 : 4 });
      current = intensity;
    }
  }
  setInterval(sample, SAMPLE_MS);
  document.addEventListener('visibilitychange', sample);

  // Fast path for on/off: the overlay being added or removed, or the trigger changing state.
  // The label itself changes every frame, so it is left to the poll.
  // The map's DOM churns constantly, so sample only when the trigger or overlay comes or goes.
  let watchedTrigger = null;
  let hadOverlay = false;
  const triggerObserver = new MutationObserver(sample);
  function onPageChange() {
    const trigger = document.querySelector(SELECTORS.trigger);
    const hasOverlay = Boolean(document.querySelector(SELECTORS.overlay));
    if (trigger === watchedTrigger && hasOverlay === hadOverlay) return;
    if (trigger !== watchedTrigger) {
      triggerObserver.disconnect();
      watchedTrigger = trigger;
      if (trigger) triggerObserver.observe(trigger, { attributes: true, attributeFilter: ['aria-pressed', 'hidden'] });
    }
    hadOverlay = hasOverlay;
    sample();
  }
  new MutationObserver(onPageChange).observe(document.body || document.documentElement, { childList: true, subtree: true });
  onPageChange();

  /** Clicks the map's radar button once, only when the radar is offered and off. */
  function enableRadar() {
    const trigger = document.querySelector(SELECTORS.trigger);
    if (!trigger || trigger.hidden || trigger.closest('[hidden]')) return;
    if (trigger.getAttribute('aria-pressed') === 'true') return;
    trigger.click();
  }

  // Music --------------------------------------------------------------------------
  async function startMusic() {
    if (!music) music = new IntensityMusic({ volume: settings.volume, intensity: last.intensity });
    current = last.intensity;
    music.setIntensity(current, { glide: 0.01 });
    music.setVolume(settings.volume);
    playing = true;
    ui?.setPlaying(true);
    try {
      await music.start();
    } catch (error) {
      console.warn('[air-tough] could not start audio:', error);
      playing = false;
      ui?.setPlaying(false);
    }
    sample();
  }
  function stopMusic() {
    if (music && playing) music.stop();
    playing = false;
    ui?.setPlaying(false);
  }
  function setVolume(value) {
    const v = Math.min(1, Math.max(0, Number(value) || 0));
    settings.volume = v;
    music?.setVolume(v);
    chrome.storage.local.set({ volume: v });
  }

  // Enable / disable ----------------------------------------------------------------
  function mount() {
    if (ui) return;
    ui = createControl({ onStart: startMusic, onStop: stopMusic, onVolume: setVolume, onEnableRadar: enableRadar, volume: settings.volume });
    sample();
  }
  function unmount() {
    stopMusic();
    ui?.destroy();
    ui = null;
  }

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    for (const [key, { newValue }] of Object.entries(changes)) if (key in DEFAULTS) settings[key] = newValue ?? DEFAULTS[key];
    if ('volume' in changes) {
      music?.setVolume(settings.volume);
      ui?.setVolume(settings.volume);
    }
    if ('enabled' in changes) settings.enabled ? mount() : unmount();
    sample();
  });

  if (settings.enabled) mount();
  console.info('[air-tough] loaded (content script)');
})();
