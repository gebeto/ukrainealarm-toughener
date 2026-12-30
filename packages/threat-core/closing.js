// Closing detection: decides from successive distance readings whether a target is closing in.
// Shared by the extension (radar label distances) and the targets-server web client (per-track distances).
// Pure and import-free, so browsers can load it unbuilt.

/** A falling distance of at least this much counts as closing; a rise of this much as turning away. */
export const MIN_CLOSING_KM = 1;
/** Closing ends when the distance has not fallen by MIN_CLOSING_KM for this long. */
export const HOLD_MS = 60 * 1000;
/** A missing distance lasting this long or less keeps the tracker's state; a longer one resets it. */
export const GAP_MS = 3000;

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
