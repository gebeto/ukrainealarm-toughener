// Threat intensity from the radar distance: pure functions, no browser APIs. Loaded by content.js and node tests.

/** Targets this close or closer give full intensity. */
export const NEAR_KM = 30;
/** Targets this far or farther give zero intensity. */
export const FAR_KM = 300;
/** Targets this close or closer give full intensity even when not approaching. */
export const FLOOR_KM = 20;
/** Shape of the distance → intensity curve; above 1 keeps far targets subdued. */
export const CURVE = 1.5;

const clamp01 = (v) => Math.min(1, Math.max(0, v));

/** 1 at NEAR_KM or closer, 0 at FAR_KM or farther, rising smoothly in between. */
export function intensityFor(km) {
  if (!Number.isFinite(km)) return 0;
  return clamp01((FAR_KM - km) / (FAR_KM - NEAR_KM)) ** CURVE;
}

/**
 * Threat from the radar reading.
 * @param {{km:number|null, approaching:boolean}} reading
 * @returns {number} intensity in [0, 1]
 */
export function threatFor({ km, approaching }) {
  if (km == null) return 0;
  return km <= FLOOR_KM || approaching ? intensityFor(km) : 0;
}
