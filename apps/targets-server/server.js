#!/usr/bin/env bun
// HTTP proxy that serves the live alerts.in.ua OSINT tracks feed as decoded JSON.
import express from 'express';
import { createRequire } from 'node:module';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodeBuffer, toGeoJSON, toSummary, toTracks } from './osint_decode.js';

export const UPSTREAM_URL = 'https://api.alerts.in.ua/v4/tracks/osint.mp';
const TIMEOUT_MS = 10_000;
/** Plain-text "what is my IP" service queried once at startup. */
export const PUBLIC_IP_URL = 'https://api.ipify.org';
const PUBLIC_IP_TIMEOUT_MS = 5_000;
const WILDCARD_HOSTS = new Set(['0.0.0.0', '::']);

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(HERE, 'public');
const require = createRequire(import.meta.url);
/** Folder of the shared threat package (@air-tough/threat-core) whose modules are served at /lib/. */
export const THREAT_CORE_DIR = path.dirname(require.resolve('@air-tough/threat-core/package.json'));
/** Shared modules the web client loads from /lib/; every other file of the package stays unreachable. */
export const SHARED_MODULES = ['assess.js', 'closing.js', 'intensity-music.js'];
const LEAFLET_DIST = path.join(path.dirname(require.resolve('leaflet/package.json')), 'dist');

class UpstreamError extends Error {}

async function fetchSnapshot(fetchImpl, url) {
  let res;
  try {
    res = await fetchImpl(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch (err) {
    throw new UpstreamError(`upstream request failed: ${err.message}`);
  }
  if (!res.ok) throw new UpstreamError(`upstream responded with status ${res.status}`);
  try {
    const doc = decodeBuffer(new Uint8Array(await res.arrayBuffer()));
    if (!doc || !Array.isArray(doc.t)) throw new Error('missing tracks table');
    return doc;
  } catch (err) {
    throw new UpstreamError(`could not decode upstream payload: ${err.message}`);
  }
}

export function createApp({ fetchImpl = globalThis.fetch, upstreamUrl = UPSTREAM_URL } = {}) {
  const app = express();

  app.get('/osint', async (req, res) => {
    const format = req.query.format ?? 'json';
    if (format !== 'json' && format !== 'geojson') {
      return res.status(400).json({ error: `unsupported format: ${format} (use json or geojson)` });
    }
    try {
      const doc = await fetchSnapshot(fetchImpl, upstreamUrl);
      res.json(format === 'geojson' ? toGeoJSON(toTracks(doc)) : toSummary(doc));
    } catch (err) {
      if (!(err instanceof UpstreamError)) console.error(err);
      res.status(502).json({ error: err.message });
    }
  });

  app.use(express.static(PUBLIC_DIR));
  for (const name of SHARED_MODULES) {
    app.get(`/lib/${name}`, (req, res) => res.sendFile(path.join(THREAT_CORE_DIR, name)));
  }
  app.use('/vendor/leaflet', express.static(LEAFLET_DIST));

  return app;
}

/** Non-internal IPv4 addresses from an `os.networkInterfaces()` result. */
export function networkAddresses(ifaces) {
  return Object.values(ifaces ?? {})
    .flat()
    .filter((a) => a && !a.internal && (a.family === 'IPv4' || a.family === 4))
    .map((a) => a.address);
}

/** Resolves with this machine's public IPv4 address as seen by `url`. */
export async function lookupPublicIp(fetchImpl = globalThis.fetch, url = PUBLIC_IP_URL) {
  const res = await fetchImpl(url, { signal: AbortSignal.timeout(PUBLIC_IP_TIMEOUT_MS) });
  if (!res.ok) throw new Error(`status ${res.status}`);
  const ip = (await res.text()).trim();
  if (!net.isIPv4(ip)) throw new Error('response is not an IPv4 address');
  return ip;
}

/**
 * Starts the server and logs where it can be reached. Resolves with the listening
 * `http.Server`; for a wildcard host, `server.publicIpLookup` settles once the public
 * address line has been logged (the lookup never delays serving).
 */
export async function startServer({
  port = 3000,
  host = '0.0.0.0',
  fetchImpl = globalThis.fetch,
  interfaces = os.networkInterfaces,
  log = console.log,
  ...appOptions
} = {}) {
  const server = createApp({ fetchImpl, ...appOptions }).listen(port, host);
  await new Promise((resolve, reject) => {
    server.once('listening', resolve);
    server.once('error', reject);
  });
  const actualPort = server.address().port;
  const url = (h) => `http://${h}:${actualPort}/`;

  log(`targets server listening on ${host}:${actualPort} (feed at /osint)`);
  if (!WILDCARD_HOSTS.has(host)) {
    log(`  url:     ${url(net.isIPv6(host) ? `[${host}]` : host)}`);
    return server;
  }
  log(`  local:   ${url('localhost')}`);
  const addrs = networkAddresses(interfaces());
  if (addrs.length === 0) log('  network: none found');
  for (const a of addrs) log(`  network: ${url(a)}`);

  server.publicIpLookup = lookupPublicIp(fetchImpl).then(
    (ip) => log(`  public:  ${url(ip)} (reachable only if port ${actualPort} is open/forwarded to this machine)`),
    (err) => log(`  public:  unavailable (${err.message})`),
  );
  return server;
}

if (import.meta.main) {
  startServer({ port: Number(process.env.PORT) || 3000, host: process.env.HOST || '0.0.0.0' }).catch((err) => {
    console.error(`could not start targets server: ${err.message}`);
    process.exit(1);
  });
}
