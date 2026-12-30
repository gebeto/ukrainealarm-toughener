# Design

## Context

See proposal.md for motivation. Current state that shapes the approach:

- `extension/` has no bundler. `content.js` is a classic content script that loads `assess.js`, `radar.js`, `ui.js` and `intensity-music.js` with `import(chrome.runtime.getURL(...))`, which is why the manifest lists them under `web_accessible_resources`. `popup.js` is a plain script.
- `radar.js` mixes two concerns: DOM reading for the map (`SELECTORS`, `parseDistanceKm`, `readRadar`), which is extension-only, and the `ClosingTracker` with `MIN_CLOSING_KM`, `HOLD_MS`, `GAP_MS`, which the web client also uses.
- `targets-server/server.js` serves `extension/{assess,radar,intensity-music}.js` at `/lib/` from an allow-list (`SHARED_MODULES`). `public/app.js` imports `/lib/...` by absolute URL; `public/threat.js` takes `nextThreat` and `ClosingTracker` as arguments so that Node tests can pass the real files from `../../extension/`.
- Tests use `node:test` + `node:assert/strict`. `extension/tests/content.test.mjs` runs `content.js` against a fake page and swaps `ui.js` and `intensity-music.js` for stubs through a fake `chrome.runtime.getURL` that returns `data:` URLs.
- `osint_decode.js` and `server.js` detect "run as main" by comparing `process.argv[1]` to the module path.
- Bun 1.3.6 is installed locally; CI uses `actions/setup-node`.

## Goals / Non-Goals

**Goals:**
- Target layout:
  ```
  package.json            workspaces: ["apps/*", "packages/*"], root scripts
  bun.lock
  packages/threat-core/   @air-tough/threat-core
    assess.js  closing.js  intensity-music.js  index.js  tests/
  apps/extension/         @air-tough/extension
    manifest.json  popup.html  build.ts  src/{content,popup,radar,ui}.js  tests/  dist/ (ignored)
  apps/targets-server/    @air-tough/targets-server
    server.js  osint_decode.js  public/  test/
  scripts/package.sh      dist/ (zips, ignored)
  ```
- Keep user-facing behavior byte-for-byte equivalent: same intensities, same status text, same `/osint` output.
- Keep git history readable: move files with `git mv` before editing them.

**Non-Goals:**
- No TypeScript conversion of existing sources (only the small `build.ts` script is TS, which Bun runs natively).
- No bundling of the targets-server web client; it stays no-build.
- No change to `threat.js`'s dependency-injection API (`createThreatModel({ nextThreat, ClosingTracker })`), although it could now import the package directly; that is a separate cleanup.
- No Chrome Web Store publishing, minification or source maps in the release.

## Decisions

### 1. Bun workspaces with `apps/*` and `packages/*`
Root `package.json` is `private`, declares `"workspaces": ["apps/*", "packages/*"]` and holds dev-only scripts. Apps depend on the shared package with `"@air-tough/threat-core": "workspace:*"`; Bun links it into `node_modules`. One `bun.lock` at the root; `targets-server/package-lock.json` is deleted.
*Alternative:* a flat `shared/` folder imported by relative path. Rejected: that is what we have now, and it keeps the cross-folder coupling the spec forbids.

### 2. Shared package contents and the `radar.js` split
`packages/threat-core` gets `assess.js` and `intensity-music.js` unchanged, plus a new `closing.js` holding `ClosingTracker`, `MIN_CLOSING_KM`, `HOLD_MS`, `GAP_MS` moved out of `radar.js`. `apps/extension/src/radar.js` keeps `SELECTORS`, `parseDistanceKm`, `readRadar` and re-exports the closing symbols from the package so existing extension imports keep working. `package.json` `exports` maps `.` → `index.js` (re-exports all three) and `./assess.js`, `./closing.js`, `./intensity-music.js` to the files; `"type": "module"`, no dependencies.
The files must stay free of bare imports (they are served raw to the browser), so `closing.js` and `assess.js` must not import each other via the package name; today they have no imports at all and that stays true.
*Alternative:* move all of `radar.js` into the package. Rejected: its selectors and label parsing describe map.ukrainealarm.com's DOM and belong to the extension.

### 3. Extension build with `Bun.build`, content script as IIFE
`apps/extension/build.ts` cleans `dist/`, then calls `Bun.build` twice (or once with two entrypoints if output naming allows): `src/content.js` and `src/popup.js` with `format: "iife"`, `target: "browser"`, no minification, no splitting, no source maps. It copies `manifest.json` and `popup.html` into `dist/`, then runs the existing "every file the manifest references exists" check (moved from `package.sh` into the build) and fails the build on a missing file.
`content.js` switches to static `import` statements at the top and keeps its async IIFE body for `await chrome.storage...`. The manifest drops `web_accessible_resources` and keeps `content_scripts.js: ["content.js"]` and `default_popup: "popup.html"` (paths relative to `dist/`).
*Why IIFE:* MV3 content scripts declared in the manifest cannot be ES modules; a single bundled classic script removes the runtime loader and the web-accessible files that page scripts could fetch.
*Alternative:* a copy step that puts threat-core's files next to the sources and keeps `import(getURL)`. Rejected by the user in favor of the bundler.

### 4. targets-server serves `/lib/` from the package
`server.js` resolves the package folder with `path.dirname(require.resolve('@air-tough/threat-core/package.json'))` (same pattern already used for Leaflet) and serves `SHARED_MODULES = ['assess.js', 'closing.js', 'intensity-music.js']` from it with one explicit route per file, keeping the allow-list. `public/app.js` imports `/lib/closing.js` instead of `/lib/radar.js`. The `/lib/radar.js` route goes away (the spec lists it as a 404).
*Alternative:* bundle the web client with `Bun.build` or Bun's HTML imports. Rejected: adds a build step to the server for no user-visible gain; can be done later.

### 5. Bun as runtime and test runner
- `"start": "bun server.js"`; root `"start:server": "bun --cwd apps/targets-server start"` (or `bun run --filter`). Express 5 runs under Bun.
- "Run as main" checks use `import.meta.main` in `server.js` and `osint_decode.js`.
- Tests: `node:test` → `bun:test` (`test`, `beforeAll`, `afterAll`); keep `node:assert/strict` assertions to minimize churn (Bun supports it). Test files keep their names; Bun picks up `*.test.{js,mjs}`.
- Root `"test": "bun test"` from the root discovers every workspace's tests. Each workspace also gets its own `"test": "bun test"`.
- `content.test.mjs`: replace the `getURL` data-URL trick with `mock.module('../src/ui.js', ...)` and `mock.module('@air-tough/threat-core/intensity-music.js', ...)` (and the matching specifier `content.js` actually uses) before `await import('../src/content.js')`. The fake `document`, `chrome.storage`, timers and `Date.now` stay. `chrome.runtime.getURL` is no longer needed by `content.js`.
- `targets-server/test/threat.test.js` imports `nextThreat`, `intensityFor`, `ClosingTracker` from `@air-tough/threat-core`; `static.test.js` reads the expected `/lib/` sources from the resolved package folder and adds the new 404 paths.

### 6. Tests move with the code they cover
`assess.test.mjs` moves to `packages/threat-core/tests/`. The `ClosingTracker` cases in `radar.test.mjs` move to `packages/threat-core/tests/closing.test.mjs`; label parsing and `readRadar` cases stay in `apps/extension/tests/radar.test.mjs`.

### 7. Packaging and CI
- Root `"build": "bun run --filter @air-tough/extension build"`, `"package": "./scripts/package.sh"`.
- `scripts/package.sh` runs the extension build, reads the version with `bun -e` (or `jq`-free Bun one-liner) from `apps/extension/manifest.json`, and zips the contents of `apps/extension/dist/` into `dist/air-tough-<version>.zip`. The manifest-references check now lives in the build.
- `release.yml`: `oven-sh/setup-bun@v2` (pin `bun-version` to the version in root `packageManager`), `bun install --frozen-lockfile`, tag/version check with `bun -e`, `bun test` at root, then `./scripts/package.sh`. Release upload steps unchanged.
- Root `package.json` sets `"packageManager": "bun@1.3.6"` so local and CI versions agree.

## Risks / Trade-offs

- [Developers who Load-unpacked `extension/` lose it after the move] → README and `apps/extension/README.md` say to run `bun run build` and load `apps/extension/dist/`; mention `bun run build --watch` if added (optional).
- [`mock.module` must intercept the exact specifier `content.js` imports] → mock both the relative `./ui.js` path (resolved from the test) and the package specifier; the test asserts music stub calls, so a missed mock fails loudly rather than silently using Web Audio.
- [Bun's `node:test`/`node:assert` compatibility gaps] → use `bun:test` for structure; only `assert` from `node:assert/strict`, which Bun implements fully. If an assertion behaves differently, switch that file to `expect`.
- [IIFE bundle changes how errors and `console.info('[air-tough] loaded')` appear] → behavior is the same; verify manually on the map once (task).
- [Express under Bun differs from Node in edge cases (e.g. `sendFile`, `server.address()`)] → the existing server, static and startup tests run under Bun and cover these paths.
- [Ignored fixtures (`*.mp`) under `targets-server/` are not moved by `git mv`] → move them by hand; `decode.test.js` already skips when the fixture is absent.
- [Served `/lib/` files must stay import-free] → a threat-core test asserts that its three modules contain no `import` statements of bare specifiers.

## Migration Plan

1. Land the change in one PR; it is a repository refactor with no data or deploy migration.
2. Anyone running targets-server from a checkout: `bun install` at the root, then `bun run start:server` (or `cd apps/targets-server && bun start`).
3. Extension users installing from Releases are unaffected; the next tagged release produces the smaller zip. Existing installs keep working because storage keys and behavior are unchanged.
4. Rollback: revert the PR; nothing outside the repo depends on the old paths except the README links, which revert with it.

## Open Questions

- Whether to add a `--watch` mode to the extension build for development. Can be added any time without changing specs.
