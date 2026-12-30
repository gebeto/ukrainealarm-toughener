// Web client orchestrator: geolocation, polling /osint, map, panel, list and music.
// Threat rules come from the shared @air-tough/threat-core modules (served at /lib/), geometry from threat.js.
// The user's position never leaves the browser: /osint is requested with no query, headers or body.
import { nextThreat } from '/lib/assess.js';
import { ClosingTracker } from '/lib/closing.js';
import { IntensityMusic } from '/lib/intensity-music.js';
import { createThreatModel, describe } from './threat.js';

const L = window.L;

const POLL_MS = 10_000;
const FEED_REQUEST_TIMEOUT_MS = 15_000;
const FEED_GIVE_UP_MS = 2 * 60_000;
const DEFAULT_VOLUME = 0.6;
const MANUAL_POSITION_KEY = 'airTough.manualPosition';
const VOLUME_KEY = 'airTough.volume';
const TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const TILE_ATTRIBUTION = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';
const UKRAINE = [48.8, 31.2];

const $ = (id) => document.getElementById(id);
const ui = {
  start: $('start'), stop: $('stop'), volume: $('volume'), volumeValue: $('volume-value'),
  meter: document.querySelector('.meter'), meterFill: $('meter-fill'), meterValue: $('meter-value'),
  status: $('status'), list: $('targets'),
};

// ---- State ------------------------------------------------------------------------------------
const model = createThreatModel({ nextThreat, ClosingTracker });
let geoFix = null;              // latest geolocation position
let manual = readManualPosition(); // pin placed by hand, used only without geoFix
let tracks = [];                // last successful snapshot
let feed = 'loading';           // loading | ok | unreachable | unavailable
const startedAt = Date.now();
let lastSuccessAt = null;
let result = { targets: [], intensity: 0, driving: null };
let centred = false;

const userPosition = () => geoFix ?? manual;

// ---- Map --------------------------------------------------------------------------------------
const map = L.map('map', { zoomControl: true }).setView(UKRAINE, 6);
L.tileLayer(TILE_URL, { maxZoom: 18, attribution: TILE_ATTRIBUTION }).addTo(map);

let userMarker = null;
let drivingLine = null;
/** @type {Map<string, {marker: L.Marker, path: L.Polyline|null, iconKey: string}>} */
const layers = new Map();

map.on('click', (e) => {
  if (geoFix) return; // a real fix always wins over a pin
  manual = { lat: e.latlng.lat, lng: e.latlng.lng };
  try { localStorage.setItem(MANUAL_POSITION_KEY, JSON.stringify(manual)); } catch {}
  refresh();
});

function readManualPosition() {
  try {
    const p = JSON.parse(localStorage.getItem(MANUAL_POSITION_KEY) ?? 'null');
    return p && Number.isFinite(p.lat) && Number.isFinite(p.lng) ? { lat: p.lat, lng: p.lng } : null;
  } catch {
    return null;
  }
}

// ---- Geolocation ------------------------------------------------------------------------------
if ('geolocation' in navigator) {
  navigator.geolocation.watchPosition(
    (pos) => {
      geoFix = { lat: pos.coords.latitude, lng: pos.coords.longitude };
      refresh();
    },
    (err) => {
      // Denied: drop any fix so the pin takes over. Timeouts and "unavailable" keep the last fix.
      if (err.code === err.PERMISSION_DENIED) geoFix = null;
      console.info('[air-tough] geolocation:', err.message);
      refresh();
    },
    { enableHighAccuracy: false, maximumAge: 60_000 },
  );
}

// ---- Feed -------------------------------------------------------------------------------------
let polling = false;
async function poll() {
  if (polling) return;
  polling = true;
  try {
    const res = await fetch('/osint', { signal: AbortSignal.timeout(FEED_REQUEST_TIMEOUT_MS), cache: 'no-store' });
    if (!res.ok) throw new Error(`status ${res.status}`);
    const body = await res.json();
    tracks = Array.isArray(body?.tracks) ? body.tracks : [];
    lastSuccessAt = Date.now();
    feed = 'ok';
  } catch (error) {
    console.warn('[air-tough] feed:', error.message ?? error);
    if (Date.now() - (lastSuccessAt ?? startedAt) >= FEED_GIVE_UP_MS) {
      tracks = [];
      feed = 'unavailable';
    } else {
      feed = 'unreachable';
    }
  } finally {
    polling = false;
    refresh();
  }
}

// ---- Assessment and rendering -----------------------------------------------------------------
function refresh() {
  const user = userPosition();
  model.setUser(user);
  result = model.assess(tracks, Date.now());
  renderUser(user);
  renderTargets(user);
  renderPanel(user);
  followMusic();
}

function renderUser(user) {
  if (!user) {
    userMarker?.remove();
    userMarker = null;
    return;
  }
  if (!userMarker) {
    userMarker = L.marker([user.lat, user.lng], {
      icon: L.divIcon({ className: 'user-icon', html: '<div></div>', iconSize: [22, 22], iconAnchor: [11, 11] }),
      zIndexOffset: 1000,
      keyboard: false,
    }).bindTooltip('You').addTo(map);
  } else {
    userMarker.setLatLng([user.lat, user.lng]);
  }
  if (!centred) {
    centred = true;
    map.setView([user.lat, user.lng], 8);
  }
}

const ARROW_SVG = '<svg class="arrow" viewBox="0 0 24 24" style="transform: rotate(%deg)"><path d="M12 2 L19 21 L12 17 L5 21 Z"/></svg>';
const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const hasPosition = (t) => Number.isFinite(t.lat) && Number.isFinite(t.lng);
const formatKm = (km) => (km == null ? '— km' : `${km < 10 ? km.toFixed(1) : Math.round(km)} km`);

function targetName(track) {
  const kind = track.kind ?? 'unknown';
  return track.label ? `${kind} · ${track.label}` : kind;
}

function iconFor(target) {
  const { heading } = target.track;
  const hasHeading = Number.isFinite(heading);
  const key = `${hasHeading ? heading : 'dot'}|${target.approaching}`;
  const html = hasHeading ? ARROW_SVG.replace('%', String(heading)) : '<div class="dot"></div>';
  const className = `target-icon${target.approaching ? ' approaching' : ''}`;
  return { key, icon: L.divIcon({ className, html, iconSize: [24, 24], iconAnchor: [12, 12] }) };
}

function renderTargets(user) {
  const present = new Set();
  for (const target of result.targets) {
    const { track } = target;
    if (!hasPosition(track)) continue;
    present.add(track.id);
    const latlng = [track.lat, track.lng];
    const { key, icon } = iconFor(target);
    const tip = `${escapeHtml(targetName(track))}<br>${formatKm(target.km)}${target.approaching ? ' · toward you' : ''}`;
    let entry = layers.get(track.id);
    if (!entry) {
      const marker = L.marker(latlng, { icon, keyboard: false }).bindTooltip(tip).addTo(map);
      entry = { marker, path: null, iconKey: key };
      layers.set(track.id, entry);
    } else {
      entry.marker.setLatLng(latlng);
      entry.marker.setTooltipContent(tip);
      if (entry.iconKey !== key) {
        entry.marker.setIcon(icon);
        entry.iconKey = key;
      }
    }
    const points = (track.path ?? []).filter(hasPosition).map((p) => [p.lat, p.lng]);
    if (points.length) {
      points.push(latlng);
      const style = { color: target.approaching ? '#ff3b30' : '#ffb000', weight: 2, opacity: 0.7 };
      if (!entry.path) entry.path = L.polyline(points, style).addTo(map);
      else entry.path.setLatLngs(points).setStyle(style);
    } else if (entry.path) {
      entry.path.remove();
      entry.path = null;
    }
  }
  for (const [id, entry] of layers) {
    if (present.has(id)) continue;
    entry.marker.remove();
    entry.path?.remove();
    layers.delete(id);
  }

  const driving = result.driving;
  if (user && driving && hasPosition(driving.track)) {
    const line = [[user.lat, user.lng], [driving.track.lat, driving.track.lng]];
    const label = formatKm(driving.km);
    if (!drivingLine) {
      drivingLine = L.polyline(line, { color: '#ff3b30', weight: 2, dashArray: '6 6' })
        .bindTooltip(label, { permanent: true, direction: 'center', className: 'distance-tooltip' })
        .addTo(map);
    } else {
      drivingLine.setLatLngs(line).setTooltipContent(label);
    }
  } else if (drivingLine) {
    drivingLine.remove();
    drivingLine = null;
  }
}

function renderPanel(user) {
  const percent = Math.round(result.intensity * 100);
  ui.meterFill.style.width = `${percent}%`;
  ui.meterValue.textContent = `${percent}%`;
  ui.meter.setAttribute('aria-valuenow', String(percent));
  ui.status.textContent = describe({
    hasUser: Boolean(user),
    feed,
    count: result.targets.length,
    approachingCount: result.targets.filter((t) => t.approaching).length,
    driving: result.driving,
    intensity: result.intensity,
  });

  const items = result.targets.map((target) => {
    const li = document.createElement('li');
    if (target.approaching) li.className = 'approaching';
    li.innerHTML = `<span class="name">${escapeHtml(targetName(target.track))}</span>`
      + `<span class="km">${formatKm(target.km)}</span>`
      + `<span class="flag">${target.km == null ? '' : target.approaching ? 'toward you' : 'not toward you'}</span>`;
    if (hasPosition(target.track)) li.addEventListener('click', () => map.panTo([target.track.lat, target.track.lng]));
    return li;
  });
  if (!items.length) {
    const li = document.createElement('li');
    li.className = 'empty';
    li.textContent = feed === 'loading' ? 'Loading…' : 'No targets';
    items.push(li);
  }
  ui.list.replaceChildren(...items);
}

// ---- Music ------------------------------------------------------------------------------------
let volume = readVolume();
let music = null;
let playing = false;
let current = 0;

function readVolume() {
  const v = Number(localStorage.getItem(VOLUME_KEY));
  return localStorage.getItem(VOLUME_KEY) != null && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : DEFAULT_VOLUME;
}

function showVolume() {
  const pct = Math.round(volume * 100);
  ui.volume.value = String(pct);
  ui.volumeValue.textContent = `${pct}%`;
}

function setPlaying(value) {
  playing = value;
  ui.start.hidden = value;
  ui.stop.hidden = !value;
}

async function startMusic() {
  if (!music) music = new IntensityMusic({ volume, intensity: result.intensity });
  current = result.intensity;
  music.setIntensity(current, { glide: 0.01 });
  music.setVolume(volume);
  setPlaying(true);
  try {
    await music.start();
  } catch (error) {
    console.warn('[air-tough] could not start audio:', error);
    setPlaying(false);
  }
}

function stopMusic() {
  if (music && playing) music.stop();
  setPlaying(false);
}

function followMusic() {
  if (!music || !playing) return;
  const next = result.intensity;
  if (next === current) return;
  music.setIntensity(next, { glide: next > current ? 1.5 : 4 });
  current = next;
}

ui.start.addEventListener('click', startMusic);
ui.stop.addEventListener('click', stopMusic);
ui.volume.addEventListener('input', () => {
  volume = Number(ui.volume.value) / 100;
  ui.volumeValue.textContent = `${Math.round(volume * 100)}%`;
  try { localStorage.setItem(VOLUME_KEY, String(volume)); } catch {}
  music?.setVolume(volume);
});

// ---- Boot -------------------------------------------------------------------------------------
showVolume();
refresh();
poll();
setInterval(poll, POLL_MS);

/** Debug handle for DevTools (see README, "Simulate an approach"). */
window.airTough = {
  get user() { return userPosition(); },
  get result() { return result; },
  poll,
};
