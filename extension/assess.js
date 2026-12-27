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

/** How fast the intensity eases down, per second, once a target farther than FLOOR_KM stops approaching. */
export const DECAY_PER_S = 0.02;

/**
 * Next threat for a reading that has a radar distance, given the last such result.
 * Approaching or within FLOOR_KM: same as threatFor. Otherwise the held intensity falls by
 * DECAY_PER_S per second, never below 0 nor above intensityFor(km). A held value older than
 * gapMs (or none) counts as 0, so a new target that is not approaching starts calm.
 * @param {{km:number, approaching:boolean}} reading
 * @param {{intensity:number, at:number}|null} held
 * @param {number} now ms
 * @param {{gapMs:number}} options
 * @returns {{intensity:number, at:number}}
 */
export function nextThreat({ km, approaching }, held, now, { gapMs }) {
  if (km == null || km <= FLOOR_KM || approaching) return { intensity: threatFor({ km, approaching }), at: now };
  const fresh = held && now - held.at <= gapMs;
  const base = fresh ? held.intensity : 0;
  const elapsedS = fresh ? Math.max(0, now - held.at) / 1000 : 0;
  const intensity = Math.min(intensityFor(km), Math.max(0, base - DECAY_PER_S * elapsedS));
  return { intensity, at: now };
}
