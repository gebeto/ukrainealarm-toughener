# Architecture

Air Tough is a Manifest V3 Chrome extension with no background worker. Its content script and popup are written as ES modules and bundled by `apps/extension/build.ts` (`Bun.build`, IIFE) into two self-contained classic scripts in `apps/extension/dist/`; the extension loads no other file at runtime and declares no web-accessible resources.

## 0. Repository layout

The repository is a Bun workspace (`package.json` at the root, one `bun.lock`). The threat rules and the music engine live once, in a shared package that both apps depend on with `workspace:*`:

```mermaid
flowchart LR
  CORE["packages/threat-core<br/>@air-tough/threat-core<br/>assess.js · closing.js · intensity-music.js<br/>(plain ES modules, no imports)"]
  EXT["apps/extension<br/>src/ → build.ts → dist/"]
  SRV["apps/targets-server<br/>server.js · public/"]
  CORE -->|"bundled into dist/content.js"| EXT
  CORE -->|"served raw at /lib/"| SRV
```

| Command (repository root) | Does |
|---|---|
| `bun install` | Installs every workspace |
| `bun test` | Runs the tests of all three workspaces |
| `bun run build` | Builds `apps/extension/dist/` (Load unpacked from there) |
| `bun run package` | Builds, then zips the build output into `dist/air-tough-<version>.zip` |
| `bun run start:server` | Starts targets-server (`PORT`, `HOST`) |
| `pboss start` | Starts targets-server in the background from `pboss.config.json` (needs pboss; see [Run with pboss](apps/targets-server/README.md#run-with-pboss)) |

The data path is: **DOM scraping → closing detection → intensity number → generative Web Audio**.

Specs: `openspec/specs/target-feed`, `threat-assessment` and `threat-music` each cover one stage of this path.

## 1. Module map

```mermaid
flowchart LR
  subgraph Page["map.ukrainealarm.com (page DOM)"]
    TRG["button.mapRadarTrigger<br/>aria-pressed / hidden"]
    OVL["svg.mapRadarOverlay<br/>g.__distance > text.__label<br/>'12,3 км'"]
  end

  subgraph CS["content.js (isolated world, orchestrator)"]
    LOOP["sample() every 500 ms<br/>+ MutationObservers<br/>+ visibilitychange"]
  end

  RADAR["src/radar.js<br/>readRadar()<br/>+ threat-core closing.js<br/>ClosingTracker"]
  ASSESS["threat-core assess.js<br/>nextThreat() / intensityFor()<br/>pure functions"]
  UI["ui.js<br/>createControl() in closed shadow DOM<br/>describe()"]
  MUSIC["threat-core intensity-music.js<br/>IntensityMusic (Web Audio)"]
  POPUP["popup.html / popup.js"]
  STORE[("chrome.storage.local<br/>{enabled, volume}")]

  TRG -. read .-> RADAR
  OVL -. read .-> RADAR
  LOOP --> RADAR --> LOOP
  LOOP --> ASSESS --> LOOP
  LOOP -->|update state| UI
  UI -->|onStart/onStop/onVolume/onEnableRadar| LOOP
  LOOP -->|setIntensity / setVolume| MUSIC
  LOOP -->|enableRadar: trigger.click| TRG
  POPUP <--> STORE
  LOOP <--> STORE
```

| File | Role |
|---|---|
| `apps/extension/src/content.js` | Orchestrator and the only module with state: the sample loop, observers, music lifecycle and settings |
| `apps/extension/src/radar.js` | Selectors, label parsing and radar status. Pure apart from the `doc` passed in. Re-exports the closing tracker |
| `packages/threat-core/closing.js` | `ClosingTracker` and its constants (`MIN_CLOSING_KM`, `HOLD_MS`, `GAP_MS`). Pure |
| `packages/threat-core/assess.js` | Converts a distance to an intensity. Pure functions |
| `apps/extension/src/ui.js` | The on-map panel, rendered in a closed shadow root, and the status text (`describe`) |
| `packages/threat-core/intensity-music.js` | Generative Web Audio score driven by one number from 0 to 1 |
| `apps/extension/src/popup.js`, `popup.html` | The toolbar popup with the enabled toggle and volume |

Because `radar.js` takes the DOM as a parameter and the threat-core modules are pure, their tests (`apps/extension/tests/`, `packages/threat-core/tests/`) run under `bun test` with no browser. The content-script test runs `src/content.js` against a fake page, with the UI and music replaced through `mock.module`.

## 2. One tick of the sample loop

```mermaid
sequenceDiagram
  participant T as Timer / Observer
  participant C as content.js sample()
  participant R as radar.readRadar
  participant K as ClosingTracker
  participant A as assess.nextThreat
  participant U as ui.update
  participant M as IntensityMusic

  T->>C: every 500ms, or trigger/overlay change, or visibilitychange
  alt settings.enabled == false
    C-->>T: return
  end
  C->>R: readRadar(document, {hidden})
  R-->>C: {status, km}
  C->>K: update(status=='tracking' ? km : null, now)
  K-->>C: approaching (bool)
  alt status == 'tracking'
    C->>A: nextThreat({km, approaching}, held, now, {gapMs:3000})
    A-->>C: held = {intensity, at}
  else
    Note over C: intensity = 0
  end
  C->>U: update({radar, km, approaching, intensity})
  alt playing and intensity changed
    C->>M: setIntensity(x, glide: up 1.5s / down 4s)
  end
```

The map's DOM changes all the time. To avoid sampling on every change, the body-level `MutationObserver` calls `sample()` only when the trigger or overlay is added or removed. A second observer watches the trigger's `aria-pressed` and `hidden` attributes. The distance label changes every frame, so it is left to the 500 ms poll.

## 3. Radar status (`readRadar`)

```mermaid
flowchart TD
  S([start]) --> Q1{".mapRadarTrigger exists<br/>and not hidden?"}
  Q1 -- no --> UN["unavailable<br/>(not signed in with Diia / site changed)"]
  Q1 -- yes --> Q2{"aria-pressed == 'true'?"}
  Q2 -- no --> OFF["off → panel shows 'Enable radar'"]
  Q2 -- yes --> Q3{"document.hidden?"}
  Q3 -- yes --> PA[paused]
  Q3 -- no --> Q4{"label exists and every ancestor<br/>up to overlay is displayed?"}
  Q4 -- no --> NT["no target"]
  Q4 -- yes --> Q5{"text matches /N[.,]N км|km/?"}
  Q5 -- no --> W["warn once in console"] --> NT
  Q5 -- yes --> TR["tracking, km"]
```

## 4. Closing detection (`ClosingTracker`)

The tracker uses hysteresis: it changes state only after the distance has moved by at least `MIN_CLOSING_KM = 1`. This absorbs the label's rounding and the page's interpolation.

```mermaid
stateDiagram-v2
  [*] --> Empty
  Empty --> NotClosing: first km (ref = low = km)
  NotClosing --> Closing: km <= ref - 1
  Closing --> Closing: km <= ref - 1 (ref = km, lastDropAt = now)
  Closing --> NotClosing: km >= low + 1 (turned away)
  Closing --> NotClosing: no 1 km drop for 60 s (HOLD_MS)
  NotClosing --> NotClosing: jitter within 1 km (low = min)
  NotClosing --> Empty: km missing > 3 s (GAP_MS)
  Closing --> Empty: km missing > 3 s
  Closing --> Closing: km missing <= 3 s (state kept)
```

## 5. Distance to intensity (`assess.js`)

```mermaid
flowchart TD
  IN["{km, approaching}, held, now"] --> F{"km <= 20 (FLOOR_KM)<br/>or approaching?"}
  F -- yes --> C["intensity = intensityFor(km)"]
  F -- no --> H{"held exists and<br/>younger than 3 s?"}
  H -- no --> Z["base = 0 (new target starts calm)"]
  H -- yes --> D["base = held − 0.02 × elapsed_s<br/>(≈50 s full fade)"]
  Z --> CAP
  D --> CAP["min(intensityFor(km), max(0, base))"]
  C --> OUT["{intensity, at: now}"]
  CAP --> OUT
```

`intensityFor(km)` is defined in three ranges:

| Distance | Intensity |
|---|---|
| 30 km or less (`NEAR_KM`) | 1 |
| 30 to 300 km | `((300 − km) / 270) ^ 1.5` |
| 300 km or more (`FAR_KM`) | 0 |

Full intensity can be reached in two ways. A closing target reaches it at 30 km or less (`NEAR_KM`). Any target reaches it at 20 km or less (`FLOOR_KM`), even one that is not closing.

## 6. Music engine (`IntensityMusic`)

The engine is driven by one number, the intensity `x` from 0 to 1. A 25 ms `setInterval` keeps about 120 ms of audio scheduled ahead, or 1.4 s when the tab is hidden. On each sixteenth-note `#tick()`, `intensity` glides exponentially toward `target`, and every other parameter is derived from it.

```mermaid
flowchart LR
  X["intensity x"] --> BPM["bpm = lerp(74,140, x^1.15)"]
  X --> MOOD{"on bar start"}
  MOOD -->|"x < 0.4"| CALM[calm harmony]
  MOOD -->|"x < 0.68"| TENSE[tense harmony]
  MOOD -->|"else"| BOSS["boss harmony + BOSS_LEAD motif"]
  X --> LAY["LAYERS table: gain per bus<br/>crackle, keys, melody, softDrums, warmBass →<br/>arp, hardDrums, driveBass, brass, lead,<br/>dread, radar, rocket, panic"]
  X --> FX["lowpass 2.6k→17k Hz<br/>rocket whistle 1500→330 Hz<br/>roar filter opens"]
```

Audio graph:

```mermaid
flowchart LR
  subgraph buses["14 layer buses (GainNode each)"]
    B1[keys] & B2[drums] & B3[bass] & B4[...] & B5[rocket]
  end
  NOTES["#note / #hit / #drum<br/>oscillators + noise"] --> buses
  buses --> TONE[lowpass 'tone']
  buses -->|reverb sends| REV[Convolver 1.8s] --> TONE
  TONE --> COMP[Compressor] --> CLIP[WaveShaper soft clip] --> MASTER[master gain = volume] --> OUT((destination))
```

The `LAYERS` table at the top of `packages/threat-core/intensity-music.js` sets each layer's volume for a given intensity, so the mix is tuned there.

## 7. Settings and lifecycle

```mermaid
flowchart LR
  P["Popup: Enabled checkbox, Volume slider"] -->|storage.set| S[(storage.local)]
  PANEL["Panel volume slider"] -->|setVolume → storage.set| S
  S -->|onChanged| C["content.js"]
  C -->|"enabled: true"| MOUNT["mount(): createControl"]
  C -->|"enabled: false"| UNM["unmount(): stopMusic + destroy panel"]
  C -->|volume| V["music.setVolume + ui.setVolume"]
  BTN["'Start music' click<br/>(user gesture needed for audio)"] --> ST["new IntensityMusic, then start()"]
```


## 8. Web client on targets-server

`targets-server` also serves a browser page at `/` that follows every live OSINT target instead of the one the alarm map's radar points at, and needs no Diia sign-in. It reuses the extension's threat rules and music unchanged: the server serves `assess.js`, `closing.js` and `intensity-music.js` from `packages/threat-core` at `/lib/` from an allow-list, so there is one copy of each. The user's position stays in the browser; `/osint` is requested with no location.

The data path is: **`/osint` poll → `threat.js` geometry + per-target state → shared `assess.js` / `ClosingTracker` → `IntensityMusic`**.

Spec: `openspec/specs/targets-web-client`, `track-threat-assessment` and `osint-tracks-proxy`. Usage: `apps/targets-server/README.md`.

```mermaid
flowchart LR
  UP[("api.alerts.in.ua<br/>osint.mp")] --> SRV["apps/targets-server/server.js<br/>GET /osint → decoded JSON"]
  SRV -->|"poll every 10 s<br/>(no location sent)"| APP

  subgraph Browser["apps/targets-server/public (browser)"]
    GEO["navigator.geolocation<br/>or map-click pin (localStorage)"] --> APP["app.js<br/>orchestrator"]
    APP -->|"setUser(pos)<br/>assess(tracks, now)"| THREAT["threat.js<br/>distanceKm / bearingDeg / headingAtUser<br/>TrackThreats: per-id ClosingTracker + held"]
    THREAT -->|"targets, intensity, driving"| APP
    THREAT -->|"describe(state)"| APP
    APP --> MAP["Leaflet map<br/>markers, paths, driving line"]
    APP --> PANEL["panel + target list"]
    APP -->|"setIntensity(x, glide 1.5 s up / 4 s down)"| MUSIC["IntensityMusic<br/>(/lib/intensity-music.js)"]
  end

  ASSESS["packages/threat-core/assess.js<br/>nextThreat()"] -. "served at /lib/" .-> THREAT
  RADAR["packages/threat-core/closing.js<br/>ClosingTracker"] -. "served at /lib/" .-> THREAT
```

Per target, keyed by track id:

- **Geometry:** haversine distance (R = 6371 km) from the user, and the bearing from the target to the user. The heading points at the user when it is within `HEADING_CONE_DEG` (30°) of that bearing.
- **Closing:** the target's `ClosingTracker` is fed only when its `updated` time changes, with that feed time, so repeated polls of one update are no-ops and the 60 s `HOLD_MS` means "fell ≥ 1 km between consecutive updates". A user move of more than 0.5 km resets every tracker.
- **Intensity:** `approaching = headingAtUser || tracker.approaching`, then `nextThreat` with wall-clock time and `STALE_GAP_MS` = 30 s. Ids missing from a snapshot are dropped.
- **Overall:** the music follows the highest per-target intensity; that target (nearest on ties) is the *driving* target shown with a dashed line.

`threat.js` takes `nextThreat` and `ClosingTracker` as arguments (`createThreatModel`), because `/lib/` paths exist only behind the server: the page passes the served modules, and `apps/targets-server/test/threat.test.js` passes the same modules imported from `@air-tough/threat-core`, so a breaking change to them fails both apps' tests.
