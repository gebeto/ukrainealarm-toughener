// Reads the map's own proximity radar. Selectors and label parsing are pure and testable in node;
// the only DOM access is through the `doc` and `isDisplayed` passed in.
//
// Page markup this relies on (map.ukrainealarm.com, mapSurfaceRuntime.js?v=84, 2026-12-27):
//   <button class="mapRadarTrigger" aria-pressed="true|false" hidden?>  shown to Diia-authorized users
//   <svg class="mapRadarOverlay"> … <g class="mapRadarOverlay__distance"><text class="mapRadarOverlay__label">12,3 км</text></g>
// The page sets `display: none` on the distance group when no target is drawn.
// Refresh procedure: apps/extension/README.md, "When the site changes".

export const SELECTORS = Object.freeze({
  trigger: '.mapRadarTrigger',
  overlay: '.mapRadarOverlay',
  distanceGroup: '.mapRadarOverlay__distance',
  label: '.mapRadarOverlay__label',
});

export { ClosingTracker, MIN_CLOSING_KM, HOLD_MS, GAP_MS } from '@air-tough/threat-core/closing.js';

const LABEL = /^\s*(\d+(?:[.,]\d+)?)\s*(км|km)\s*$/i;

/** "12,3 км" or "87.5 km" → kilometers; anything else → null. */
export function parseDistanceKm(text) {
  const match = LABEL.exec(String(text ?? ''));
  if (!match) return null;
  const km = Number(match[1].replace(',', '.'));
  return Number.isFinite(km) ? km : null;
}

const defaultIsDisplayed = (el) => {
  try { return el.ownerDocument.defaultView.getComputedStyle(el).display !== 'none'; } catch { return true; }
};
const reported = new Set();
const defaultWarn = (text) => console.warn('[air-tough] radar label not understood:', JSON.stringify(text));

/**
 * Current radar state.
 * @param {Document} doc
 * @param {{hidden?: boolean, isDisplayed?: (el: Element) => boolean, warn?: (text: string) => void}} [opts]
 * @returns {{status: 'unavailable'|'off'|'paused'|'no target'|'tracking', km: number|null}}
 */
export function readRadar(doc, { hidden = false, isDisplayed = defaultIsDisplayed, warn = defaultWarn } = {}) {
  const trigger = doc.querySelector(SELECTORS.trigger);
  if (!trigger || trigger.hidden || trigger.closest?.('[hidden]')) return { status: 'unavailable', km: null };
  if (trigger.getAttribute('aria-pressed') !== 'true') return { status: 'off', km: null };
  if (hidden) return { status: 'paused', km: null };
  const label = doc.querySelector(SELECTORS.label);
  if (!label) return { status: 'no target', km: null };
  // The label, its distance group and the overlay must all be displayed.
  for (let el = label; el; el = el.parentElement) {
    if (!isDisplayed(el)) return { status: 'no target', km: null };
    if (el.matches?.(SELECTORS.overlay)) break;
  }
  const text = label.textContent;
  const km = parseDistanceKm(text);
  if (km === null) {
    if (String(text ?? '').trim() && !reported.has(text)) {
      reported.add(text);
      warn(text);
    }
    return { status: 'no target', km: null };
  }
  return { status: 'tracking', km };
}
