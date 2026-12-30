# Proposal

## Why

The extension and targets-server share the threat rules (`assess.js`, the `ClosingTracker` in `radar.js`) and the music engine (`intensity-music.js`), but today that sharing is done by reaching across folders: the server serves `../extension/*.js` at `/lib/` from an allow-list, and the server's tests import `../../extension/...` by relative path. Each project has its own install, its own test command and its own lockfile (only the server has one). Turning the repo into Bun workspaces gives the shared code a home of its own, one install and one test command for everything, and a real build for the extension, which lets it drop the `import(chrome.runtime.getURL(...))` loader and its `web_accessible_resources` list.

## What Changes

- Add a root `package.json` declaring Bun workspaces `apps/*` and `packages/*`, with one `bun.lock` replacing `targets-server/package-lock.json`, and root scripts to test, build and package everything.
- **New shared package `packages/threat-core`** (`@air-tough/threat-core`): `assess.js`, `closing.js` (the `ClosingTracker` and its constants, split out of `radar.js`) and `intensity-music.js`, with their unit tests. Source stays plain ES modules that run unbuilt in the browser.
- **Move `extension/` to `apps/extension/`.** Sources move under `src/`; the DOM-specific radar reader (`readRadar`, `parseDistanceKm`, `SELECTORS`) and the UI stay in the extension and import the shared package.
- **Add an extension build** with `Bun.build`: bundles the content script (as one classic script, IIFE) and the popup into `apps/extension/dist/` together with `manifest.json` and `popup.html`. **BREAKING (dev workflow):** Load unpacked from a clone now points at `apps/extension/dist/` after `bun run build`, not at the source folder.
- The manifest drops `web_accessible_resources`; the shipped zip contains `manifest.json`, `content.js`, `popup.html` and `popup.js` only.
- **Move `targets-server/` to `apps/targets-server/`.** It depends on `@air-tough/threat-core` through `workspace:*` and serves that package's modules at `/lib/` (now `assess.js`, `closing.js`, `intensity-music.js`). The web client keeps having no build step.
- **Bun as runtime and test runner:** the server runs with `bun`, all tests run with `bun test` (migrated from `node:test` to `bun:test`), and the content-script test stubs the UI and music modules with `mock.module` instead of a fake `chrome.runtime.getURL`.
- CI (`release.yml`) and `scripts/package.sh` switch to Bun and the new paths: install with the frozen lockfile, run every workspace's tests, build the extension, zip `apps/extension/dist/`.
- Update `README.md`, `ARCHITECTURE.md` and the two project READMEs for the new layout and commands.
- No change to what the extension, the web client or `/osint` do for users.

## Capabilities

### New Capabilities
- `repository-workspace`: the repository's workspace layout and developer commands: one install, a shared threat-core package consumed by both apps, one command that runs every test, and a build that produces the loadable extension.

### Modified Capabilities
- `release-packaging`: package contents become the bundled build output (no separate module files), the version comes from `apps/extension/manifest.json`, the package is built from the build output, and the release runs every workspace's tests.
- `osint-tracks-proxy`: the shared modules served at `/lib/` come from the shared threat-core package instead of `extension/`, and the list changes from `radar.js` to `closing.js`.

## Impact

- **Moved code:** `extension/` → `apps/extension/`, `targets-server/` → `apps/targets-server/`; `assess.js`, `intensity-music.js` and the closing tracker → `packages/threat-core/`.
- **Imports:** `targets-server/public/app.js` imports `/lib/closing.js` instead of `/lib/radar.js`; `threat.test.js` imports `@air-tough/threat-core`; `content.js` uses static imports.
- **Tooling:** Bun ≥ 1.3 required for install, run, test and build; Node no longer needed. `package-lock.json` removed, `bun.lock` added; `.gitignore` gains `apps/extension/dist/`.
- **CI:** `.github/workflows/release.yml` uses `oven-sh/setup-bun`; `scripts/package.sh` builds then zips the build output.
- **Specs whose text names `extension/` paths** (`release-packaging`, `osint-tracks-proxy`) are updated; behavior specs (`target-feed`, `threat-assessment`, `threat-music`, `track-threat-assessment`, `targets-web-client`) are unchanged.
- **Docs:** root README (developer link), `ARCHITECTURE.md`, `apps/extension/README.md`, `apps/targets-server/README.md`.
