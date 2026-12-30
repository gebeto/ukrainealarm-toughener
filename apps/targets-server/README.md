# targets-server

A small Express server with two jobs:

- `GET /osint` proxies the live alerts.in.ua OSINT tracks feed and returns it decoded as JSON (`?format=geojson` for GeoJSON).
- `GET /` serves a web client: a map with your position and every live target, the distance to each, which ones are flying toward you, and the extension's threat music driven by the nearest danger.

> **Audio aid only.** The page is not an official air-raid warning. Always follow official air-raid alerts.

## Run

```sh
bun install               # once, at the repository root (Bun 1.3 or later)
bun run start:server      # from the root; or `bun start` in apps/targets-server
                          # listens on 0.0.0.0:3000 (set PORT / HOST to change it)
bun test                  # in apps/targets-server: the server's tests; at the root: every workspace
```

On startup the server prints every address it can be reached at:

```
targets server listening on 0.0.0.0:3000 (feed at /osint)
  local:   http://localhost:3000/
  network: http://192.168.1.23:3000/
  public:  http://203.0.113.5:3000/ (reachable only if port 3000 is open/forwarded to this machine)
```

- **local** works on this machine, **network** from other devices on the same network (one line per IPv4 address).
- **public** is the address the internet sees, looked up once from `api.ipify.org` right after startup (5 s timeout; on failure it prints `public:  unavailable (<reason>)` and the server keeps running). It only works from outside if your router/firewall forwards the port to this machine.
- The server binds to all interfaces (`0.0.0.0`) by default. Set `HOST=127.0.0.1` to keep it local-only; with a specific `HOST` only that URL is printed and no public lookup is made.
- There is no authentication: anyone who can reach the port can use the page and `/osint`.

Open <http://localhost:3000/>, allow location access, and press **Start music** (browsers only play audio after a click).

## Run with pboss

[pboss](https://www.npmjs.com/package/pboss) keeps the server running in the background, restarts it after a crash and captures its output. The app is defined in `pboss.config.json` at the repository root, so there are no flags to remember.

```sh
npm i -g pboss                   # once
pboss start                      # at the repository root: picks up pboss.config.json
pboss list                       # targets-server should be "online"
pboss logs targets-server        # the startup URLs above, and any errors
pboss restart targets-server
pboss stop targets-server        # stop it, keep it in the list
pboss delete targets-server      # stop it and remove it
```

- Run `pboss start` from the repository root. pboss resolves the config's relative `cwd` against the folder you run it in, so starting it from anywhere else fails with `Script not found`.
- **Port and host:** put them in `apps/targets-server/.env` (for example `PORT=4000` or `HOST=127.0.0.1`), then `pboss restart targets-server`. Setting `PORT=… pboss start` in the shell does not work once the pboss daemon is running: the server gets the daemon's environment, not yours. `.env` is git-ignored.
- **It comes back after a reboot.** A global pboss install sets up a per-user boot service, and pboss saves its process list. A started server returns after you log in again, still listening on all interfaces with no authentication. Run `pboss delete targets-server` when you no longer want it, or set `HOST=127.0.0.1` in `.env` to keep it local-only.

## The web client

- **Map:** every track from `/osint` as an arrow rotated to its heading (a dot when the feed has none), its recent path, and a dashed line with the distance to the *driving* target, the one setting the music's intensity. Targets flying toward you are red.
- **Panel:** start/stop, volume (remembered in `localStorage`), an intensity meter and a status line such as `38 km · toward you · 2 toward you · 72%`.
- **List:** targets sorted by distance; click one to pan the map to it.
- The page polls `/osint` every 10 s. If the feed fails it keeps the last targets and says so; after 2 minutes without a successful response it clears them.

No build step: the page loads `public/app.js` and `public/threat.js` directly, the shared `assess.js`, `closing.js` and `intensity-music.js` from `/lib/` (served from the `@air-tough/threat-core` workspace package in `packages/threat-core`, the same files the extension bundles, not copied), and Leaflet from `/vendor/leaflet/` (a package dependency).

### Location

- The page uses browser geolocation and follows position updates.
- If location is denied or unavailable, click the map to place your position by hand. The pin is remembered in `localStorage` (`airTough.manualPosition`) and is used only while there is no geolocation fix.
- Geolocation needs a secure context: `http://localhost` works, anywhere else serve the page over **HTTPS** (for example behind a reverse proxy with TLS). Opened through the plain-HTTP **network** or **public** URL, the browser blocks location access, so place your position with a map click.

### Privacy

- Your position stays in the browser. It is never sent to targets-server or anywhere else: `/osint` is requested with no query string, headers or body that carry it. Distances are computed in the page.
- At startup the server makes one request to `api.ipify.org` to learn its public IP (it sees the machine's IP, nothing about users). Only when `HOST` is unset or a wildcard.
- Map tiles come from OpenStreetMap (`tile.openstreetmap.org`), so the tile server sees which map area you are viewing. Change `TILE_URL` in `public/app.js` to use another provider.

### When is a target "flying toward you"?

A target counts as flying toward you when either:

1. **Its heading points at you:** the feed's heading is within 30° (`HEADING_CONE_DEG` in `public/threat.js`) of the bearing from the target to you. This reacts on the first sighting.
2. **Its distance is falling:** each time the target's `updated` time changes, its distance is fed into the shared `ClosingTracker` (the one the extension uses). A drop of at least 1 km counts as closing; closing ends after 60 s without another 1 km drop, or a 1 km rise. If you move more than 0.5 km, every target's closing state restarts so your own move is not read as targets closing.

Each target's intensity then follows the extension's rules unchanged (`nextThreat` in `packages/threat-core/assess.js`): full at 30 km or less and zero at 300 km or more when flying toward you, full at 20 km or less in any direction, otherwise easing down by 0.02 per second. The music follows the highest intensity across all targets, so a far target heading straight at you is not hidden by a nearer one flying past.

### Simulate an approach

To check the meter and music without a real threat, open the page, set your position, press **Start music**, then paste this into the DevTools console. It replaces the feed with one fake target that flies straight at you from 300 km to 10 km over two minutes:

```js
(() => {
  const realFetch = window.fetch.bind(window);
  const { lat, lng } = window.airTough.user; // your current position, read in the page only
  const t0 = Date.now(), SECONDS = 120;
  window.fetch = async (input, init) => {
    if (String(input) !== '/osint') return realFetch(input, init);
    const f = Math.min(1, (Date.now() - t0) / 1000 / SECONDS);
    const km = 300 - 290 * f;
    const track = {
      id: 'simulated', kind: 'shahed', label: 'Simulated', heading: 180,
      lat: lat + km / 111.2, lng, updated: new Date().toISOString(), path: [],
    };
    return new Response(JSON.stringify({ count: 1, tracks: [track] }), { headers: { 'content-type': 'application/json' } });
  };
  window.airTough.poll();
})();
```

The meter climbs to 100% as the target nears, and the music intensifies with it. Reload the page to go back to the live feed.
