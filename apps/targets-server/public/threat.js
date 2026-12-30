// Geometry and per-target threat state for the OSINT tracks. Pure: no DOM, no fetch, testable without a browser.
// The shared rules (nextThreat, ClosingTracker) are passed in, because the browser loads them from
// /lib/ on targets-server while tests import them from @air-tough/threat-core directly.

/** Mean Earth radius used for great-circle distances. */
export const EARTH_RADIUS_KM = 6371;
/** A heading within this many degrees of the bearing to the user counts as heading at the user. */
export const HEADING_CONE_DEG = 30;
/** A held per-target intensity older than this counts as gone (three missed 10 s polls). */
export const STALE_GAP_MS = 30_000;
/** A user move farther than this restarts every target's closing state. */
export const USER_MOVE_RESET_KM = 0.5;

const RAD = Math.PI / 180;
const isPoint = (p) => p != null && Number.isFinite(p.lat) && Number.isFinite(p.lng);

/** Great-circle (haversine) distance in km, or null when either point lacks finite coordinates. */
export function distanceKm(a, b) {
  if (!isPoint(a) || !isPoint(b)) return null;
  const dLat = (b.lat - a.lat) * RAD;
  const dLng = (b.lng - a.lng) * RAD;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Initial great-circle bearing from `from` to `to`, compass degrees in [0, 360); null without coordinates. */
export function bearingDeg(from, to) {
  if (!isPoint(from) || !isPoint(to)) return null;
  const φ1 = from.lat * RAD;
  const φ2 = to.lat * RAD;
  const Δλ = (to.lng - from.lng) * RAD;
  const y = Math.sin(Δλ) * Math.cos(φ2);
  const x = Math.cos(φ1) * Math.sin(φ2) - Math.sin(φ1) * Math.cos(φ2) * Math.cos(Δλ);
  return ((Math.atan2(y, x) / RAD) % 360 + 360) % 360;
}

/** Smallest absolute difference between two compass angles, in [0, 180]. */
export function angleDiff(a, b) {
  const d = Math.abs((((a - b) % 360) + 360) % 360);
  return d > 180 ? 360 - d : d;
}

/** Whether a track's heading points at the user: finite heading within HEADING_CONE_DEG of the bearing to the user. */
export function headingAtUser(heading, bearingToUser) {
  if (!Number.isFinite(heading) || !Number.isFinite(bearingToUser)) return false;
  return angleDiff(heading, bearingToUser) <= HEADING_CONE_DEG;
}

/**
 * Per-target threat state, keyed by track id.
 * @param {{nextThreat: Function, ClosingTracker: new () => {update(km:number, now:number):boolean, reset():void, approaching:boolean}}} rules
 */
export function createThreatModel({ nextThreat, ClosingTracker }) {
  return new TrackThreats(nextThreat, ClosingTracker);
}

class TrackThreats {
  #nextThreat;
  #ClosingTracker;
  /** @type {Map<string, {tracker: any, lastUpdated: string|null, held: {intensity:number, at:number}|null}>} */
  #state = new Map();
  #user = null;
  #anchor = null; // user position at the last closing-state reset

  constructor(nextThreat, ClosingTracker) {
    this.#nextThreat = nextThreat;
    this.#ClosingTracker = ClosingTracker;
  }

  get user() { return this.#user; }

  /** Sets the user's position ({lat, lng} or null). A move beyond USER_MOVE_RESET_KM restarts every closing tracker. */
  setUser(pos) {
    this.#user = isPoint(pos) ? { lat: pos.lat, lng: pos.lng } : null;
    if (!this.#user) return;
    if (this.#anchor && distanceKm(this.#anchor, this.#user) <= USER_MOVE_RESET_KM) return;
    this.#anchor = this.#user;
    for (const s of this.#state.values()) s.tracker.reset();
  }

  /**
   * Assesses one feed snapshot. Ids missing from `tracks` are forgotten.
   * @param {Array<{id:string, lat:number, lng:number, heading:number|null, updated:string}>} tracks
   * @param {number} now wall-clock ms
   * @returns {{targets: Array<{track:object, km:number|null, bearing:number|null, headingAtUser:boolean, approaching:boolean, intensity:number}>, intensity:number, driving:object|null}}
   */
  assess(tracks, now) {
    const seen = new Set();
    const targets = [];
    for (const track of tracks ?? []) {
      if (track?.id == null) continue;
      seen.add(track.id);
      let s = this.#state.get(track.id);
      if (!s) this.#state.set(track.id, (s = { tracker: new this.#ClosingTracker(), lastUpdated: null, held: null }));
      targets.push(this.#assessOne(track, s, now));
    }
    for (const id of this.#state.keys()) if (!seen.has(id)) this.#state.delete(id);

    targets.sort((a, b) => (a.km ?? Infinity) - (b.km ?? Infinity));
    let driving = null;
    for (const t of targets) if (t.intensity > 0 && (!driving || t.intensity > driving.intensity)) driving = t;
    return { targets, intensity: driving?.intensity ?? 0, driving };
  }

  #assessOne(track, s, now) {
    const km = this.#user ? distanceKm(this.#user, track) : null;
    if (km == null) return { track, km: null, bearing: null, headingAtUser: false, approaching: false, intensity: 0 };
    const bearing = bearingDeg(track, this.#user);
    const atUser = headingAtUser(track.heading, bearing);
    if (track.updated !== s.lastUpdated) {
      s.lastUpdated = track.updated;
      const at = Date.parse(track.updated);
      s.tracker.update(km, Number.isFinite(at) ? at : now);
    }
    const approaching = atUser || s.tracker.approaching;
    s.held = this.#nextThreat({ km, approaching }, s.held, now, { gapMs: STALE_GAP_MS });
    return { track, km, bearing, headingAtUser: atUser, approaching, intensity: s.held.intensity };
  }
}

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const towardCount = (n) => (n > 0 ? `${n} toward you` : 'none toward you');

/**
 * Status line for the panel.
 * @param {{hasUser:boolean, feed:'ok'|'unreachable'|'unavailable'|'loading', count:number, approachingCount:number,
 *          driving:{km:number, approaching:boolean}|null, intensity:number}} state
 */
export function describe({ hasUser, feed = 'ok', count = 0, approachingCount = 0, driving = null, intensity = 0 }) {
  if (!hasUser) return 'Location needed: allow access or click the map';
  if (feed === 'unavailable') return 'Feed unavailable · retrying · 0%';
  if (feed === 'loading') return 'Loading targets…';
  const percent = `${Math.round((driving ? intensity : 0) * 100)}%`;
  const body = driving
    ? `${Math.round(driving.km)} km · ${driving.approaching ? 'toward you' : 'not toward you'} · ${towardCount(approachingCount)} · ${percent}`
    : `${plural(count, 'target')} · ${towardCount(approachingCount)} · ${percent}`;
  return feed === 'unreachable' ? `Feed unreachable · retrying · ${body}` : body;
}
