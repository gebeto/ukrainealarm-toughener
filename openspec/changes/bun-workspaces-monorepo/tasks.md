# Tasks

## 1. Workspace scaffolding

- [x] 1.1 `git mv extension apps/extension` and `git mv targets-server apps/targets-server`; move the ignored `*.mp` fixtures and leave `node_modules` behind (delete it). Verify `git status` shows renames, not deletes + adds.
- [x] 1.2 Add root `package.json` (`private`, `"workspaces": ["apps/*", "packages/*"]`, `"packageManager": "bun@1.3.6"`, scripts `test`, `build`, `package`, `start:server`); rename app manifests to `@air-tough/extension` and `@air-tough/targets-server`. Verify `bun pm ls` lists both workspaces.
- [x] 1.3 Delete `apps/targets-server/package-lock.json`, run `bun install` at the root and commit `bun.lock`; add `apps/extension/dist/` and `node_modules` to the root `.gitignore`. Verify `bun install --frozen-lockfile` succeeds with no lockfile diff.

## 2. Shared package `@air-tough/threat-core`

- [x] 2.1 Create `packages/threat-core/package.json` (`"type": "module"`, `exports` for `.`, `./assess.js`, `./closing.js`, `./intensity-music.js`, `./package.json`, no dependencies, `"test": "bun test"`) and `index.js` re-exporting all three modules. Verify `bun -e "import('@air-tough/threat-core').then(m => console.log(Object.keys(m)))"` from `apps/targets-server` prints `nextThreat`, `ClosingTracker`, `IntensityMusic` among the exports.
- [x] 2.2 `git mv` `assess.js` and `intensity-music.js` from `apps/extension/` into `packages/threat-core/` unchanged. Verify `git diff -M --stat` shows pure renames.
- [x] 2.3 Move `ClosingTracker`, `MIN_CLOSING_KM`, `HOLD_MS`, `GAP_MS` from `apps/extension/radar.js` into `packages/threat-core/closing.js` with no logic change. Verify by diffing the moved block against `git show HEAD:extension/radar.js`.
- [x] 2.4 Move `assess.test.mjs` to `packages/threat-core/tests/` and split the `ClosingTracker` cases out of `radar.test.mjs` into `packages/threat-core/tests/closing.test.mjs`; migrate both to `bun:test` (keep `node:assert/strict`). Verify `bun test` in `packages/threat-core` passes with the same number of cases as before.
- [x] 2.5 Add a threat-core test asserting `assess.js`, `closing.js` and `intensity-music.js` contain no bare-specifier imports (browser-loadable unbuilt). Verify it passes, and fails if `import 'x'` is temporarily added.

## 3. Extension app and build

- [x] 3.1 Move `content.js`, `popup.js`, `radar.js`, `ui.js` into `apps/extension/src/`; `radar.js` keeps `SELECTORS`, `parseDistanceKm`, `readRadar` and re-exports the closing symbols from `@air-tough/threat-core/closing.js`; add `"@air-tough/threat-core": "workspace:*"` to the extension's dependencies. Verify `grep -rn "\.\./\.\./" apps/extension/src` finds nothing.
- [x] 3.2 Replace the `import(chrome.runtime.getURL(...))` loader in `src/content.js` with static imports (`./radar.js`, `./ui.js`, threat-core `assess.js`, `intensity-music.js`), keeping the async IIFE body; remove `web_accessible_resources` from `manifest.json`. Verify `grep -n "getURL\|web_accessible" apps/extension -r --include=*.js --include=*.json` finds nothing outside `dist/`.
- [x] 3.3 Write `apps/extension/build.ts`: clean `dist/`, `Bun.build` `src/content.js` and `src/popup.js` as `format: "iife"`, `target: "browser"`, copy `manifest.json` and `popup.html`, then fail if any file the manifest references is missing (logic moved from `scripts/package.sh`). Add `"build": "bun build.ts"`. Verify `bun run build` produces exactly `manifest.json`, `content.js`, `popup.html`, `popup.js` and that `dist/content.js` has no `import` statements.
- [x] 3.4 Rewrite `tests/content.test.mjs` for `bun:test`: stub `./ui.js` and threat-core `intensity-music.js` with `mock.module` before importing `../src/content.js`; drop the `chrome.runtime.getURL` stub. Verify all existing content-test cases pass and that the music stub records intensities.
- [x] 3.5 Migrate `radar.test.mjs` (remaining cases) and `ui.test.mjs` to `bun:test` with updated paths. Verify `bun test` in `apps/extension` passes.
- [ ] 3.6 Load `apps/extension/dist/` with Load unpacked in Chrome and open map.ukrainealarm.com. Verify no manifest/missing-file errors, the console shows `[air-tough] loaded (content script)`, the panel appears and the popup toggles/volume work.
- [x] 3.7 Update `apps/extension/README.md`: install from clone (`bun install`, `bun run build`, load `apps/extension/dist/`), tests (`bun test`), releasing paths (`apps/extension/manifest.json`, `bun run package`), and the "When the site changes" refresh notes pointing at `src/radar.js`. Verify every command in it runs as written.

## 4. targets-server app

- [x] 4.1 Add `"@air-tough/threat-core": "workspace:*"` to the server's dependencies; in `server.js` resolve the package folder like Leaflet's and set `SHARED_MODULES = ['assess.js', 'closing.js', 'intensity-music.js']` served from it. Verify `curl localhost:3000/lib/closing.js` returns the package file and `/lib/radar.js` returns 404.
- [ ] 4.2 Change `public/app.js` to import `ClosingTracker` from `/lib/closing.js`; update the comment in `public/threat.js` about where modules come from. Verify the page loads in a browser with no module errors and targets appear.
- [x] 4.3 Switch "run as main" detection in `server.js` and `osint_decode.js` to `import.meta.main`; set `"start": "bun server.js"`. Verify `bun start` and root `bun run start:server` with `PORT=4000` both listen on 4000 and print the address lines.
- [x] 4.4 Migrate `test/*.test.js` to `bun:test` (`beforeAll`/`afterAll`); `threat.test.js` imports from `@air-tough/threat-core`; `static.test.js` compares `/lib/` responses with the package files and adds `/lib/radar.js` and `/lib/package.json` to the 404 list. Verify `bun test` in `apps/targets-server` passes.
- [x] 4.5 Update `apps/targets-server/README.md` (run with `bun install` at root, `bun start` / `bun run start:server`, `bun test`; `/lib/` served from `packages/threat-core`). Verify every command in it runs as written.

## 5. Packaging, CI and repository docs

- [x] 5.1 Rewrite `scripts/package.sh`: run the extension build, read the version from `apps/extension/manifest.json` with Bun, zip the contents of `apps/extension/dist/` into `dist/air-tough-<version>.zip`. Verify `bun run package` prints the zip path and `unzip -l` lists exactly `manifest.json`, `content.js`, `popup.html`, `popup.js`.
- [ ] 5.2 Update `.github/workflows/release.yml`: `oven-sh/setup-bun@v2`, `bun install --frozen-lockfile`, tag check against `apps/extension/manifest.json` with Bun, root `bun test`, then `./scripts/package.sh`. Verify with `act` or a throwaway `v0.0.0-test` tag on a fork that the job reaches the upload step, and that a deliberately mismatched tag fails naming both versions.
- [x] 5.3 Update `ARCHITECTURE.md` (module map paths, the split of `radar.js` into `src/radar.js` + `threat-core/closing.js`, removal of the dynamic loader, section 8 `/lib/` source, new layout diagram) and the developer link at the bottom of root `README.md` to `apps/extension/README.md`. Verify every file path mentioned exists.

## 6. Integration check

- [x] 6.1 From a fresh clone: `bun install --frozen-lockfile && bun test && bun run package`. Verify all three workspaces' tests run and pass in one command, and the zip is produced.
- [x] 6.2 Verify no cross-app relative imports remain: `grep -rnE "from ['\"](\.\./)+(extension|targets-server|apps)/" apps packages` finds nothing, and `openspec validate bun-workspaces-monorepo --strict` passes.

## Workflow follow-up

- Archive the change after review, then remove it completely from `openspec/changes/archive/` as the project requires.
