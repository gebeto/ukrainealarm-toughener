// Reads the map's own proximity radar. Selectors and label parsing are pure and testable in node;
// the only DOM access is through the `doc` and `isDisplayed` passed in.
//
// Page markup this relies on (map.ukrainealarm.com, mapSurfaceRuntime.js?v=84, 2026-12-27):
//   <button class="mapRadarTrigger" aria-pressed="true|false" hidden?>  shown to Diia-authorized users
//   <svg class="mapRadarOverlay"> … <g class="mapRadarOverlay__distance"><text class="mapRadarOverlay__label">12,3 км</text></g>
// The page sets `display: none` on the distance group when no target is drawn.
// Refresh procedure: extension/README.md, "When the site changes".

export const SELECTORS = Object.freeze({
  trigger: '.mapRadarTrigger',
  overlay: '.mapRadarOverlay',
  distanceGroup: '.mapRadarOverlay__distance',
  label: '.mapRadarOverlay__label',
});

/** A falling distance of at least this much counts as closing; a rise of this much as turning away. */
export const MIN_CLOSING_KM = 1;
/** Closing ends when the distance has not fallen by MIN_CLOSING_KM for this long. */
export const HOLD_MS = 60 * 1000;
/** A missing distance lasting this long or less keeps the tracker's state; a longer one resets it. */
export const GAP_MS = 3000;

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

/**
 * Decides whether the radar's target is closing in, from successive distance readings.
 * Hysteresis of MIN_CLOSING_KM absorbs the label's rounding and the page's interpolation.
 */
export class ClosingTracker {
  constructor() {
    this.reset();
  }

  reset() {
    this.ref = null;        // reading the next drop is measured from
    this.low = null;        // lowest reading since the last state change
    this.approaching = false;
    this.lastDropAt = 0;
    this.missingSince = null; // when the current run of missing readings began
  }

  /**
   * @param {number|null} km current radar distance, or null when there is none
   * @param {number} now ms timestamp
   * @returns {boolean} whether the target is approaching
   */
  update(km, now) {
    if (km == null || !Number.isFinite(km)) {
      if (this.missingSince === null) this.missingSince = now;
      if (now - this.missingSince > GAP_MS) {
        this.reset();
        return false;
      }
      return this.approaching;
    }
    this.missingSince = null;
    if (this.ref === null) {
      this.ref = this.low = km;
    } else if (km <= this.ref - MIN_CLOSING_KM) {
      this.approaching = true;
      this.ref = this.low = km;
      this.lastDropAt = now;
    } else if (km >= this.low + MIN_CLOSING_KM) {
      this.approaching = false;
      this.ref = this.low = km;
    } else {
      this.low = Math.min(this.low, km);
    }
    if (this.approaching && now - this.lastDropAt >= HOLD_MS) this.approaching = false;
    return this.approaching;
  }
}
