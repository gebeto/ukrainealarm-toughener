#!/usr/bin/env node
// HTTP proxy that serves the live alerts.in.ua OSINT tracks feed as decoded JSON.
import express from 'express';
import { fileURLToPath } from 'node:url';
import { decodeBuffer, toGeoJSON, toSummary, toTracks } from './osint_decode.js';

export const UPSTREAM_URL = 'https://api.alerts.in.ua/v4/tracks/osint.mp';
const TIMEOUT_MS = 10_000;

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

  return app;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT) || 3000;
  createApp().listen(port, () => console.log(`osint proxy listening on http://localhost:${port}/osint`));
}
