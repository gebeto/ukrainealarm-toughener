# Air Tough: threat music for the alarm map

A Chrome extension for `https://map.ukrainealarm.com/`. It plays the adaptive score from `intensity-music.js` (in [`packages/threat-core`](../../packages/threat-core), shared with targets-server): calm while nothing is coming, rising as the target the map's **radar** is tracking gets closer to you. Intensity is 100% at 30 km or closer and 0% at 300 km or farther.

> An audio aid only, not an official warning. Always follow official air-raid alerts.

Everything stays in your browser. The extension reads the distance that the map's own proximity radar draws on the page. It opens no connections of its own and sends nothing anywhere.

## Install

1. Download `air-tough-<version>.zip` from the [latest release](https://github.com/gebeto/ukrainealarm-toughener/releases/latest) and extract it. Open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked**, and choose the extracted folder (the one with `manifest.json`). When working from a clone, build first (see [Building from a clone](#building-from-a-clone)) and choose `apps/extension/dist/`.
2. Open https://map.ukrainealarm.com/ and sign in with Diia. The map only offers its radar to signed-in users.
3. Turn the radar on: click **Enable radar** in the panel at the bottom left (or the radar button among the map's controls). In the map's dialog, use your device position or place a pin. The map remembers this, so after a reload the radar is usually already on.
4. Click **Start music** in the panel. Browsers only allow audio after a click, so you need to click again after every reload.

## Using it

- **Panel on the map:** start and stop, volume, a meter, a status line such as `Radar · 38 km · closing · 72%`, and **Enable radar** while the radar is off.
- **Popup (toolbar icon):** turn the feature on or off and set the volume. Your location is the one set in the map's radar. The extension keeps none of its own.

The map's radar draws a line from your position to the **nearest target on the map**, labeled with its distance (for example `12,3 км`). The extension reads that label about twice a second:

- The target counts as **closing** once the distance has fallen by at least 1 km. It stays closing while the distance keeps falling by 1 km at least once a minute. It stops when the distance rises 1 km above its lowest reading or stops falling for a minute.
- While the target is closing, the distance sets the intensity. When it stops closing, the music does not snap to calm: it eases down by about 2% a second, so full intensity takes about 50 s to fade out. It never stays above what the current distance would give a closing target, so it falls faster when the target is clearly moving away. A target first seen when it is not closing starts calm. The status line shows the easing value, for example `Radar · 25 km · not closing · 80%`.
- Within 20 km the music is at full intensity whether or not the target is closing, so a drone passing beside you or circling nearby still sounds at 100%. The status line then reads, for example, `Radar · 12 km · not closing · 100%`.
- If the radar label blinks out for 3 s or less, closing detection carries on when it comes back instead of starting over. The music still dips briefly during the blink, then resumes easing from where it was. A longer gap resets both, and the music starts calm.
- The radar follows the nearest target, whatever its direction. A nearer target flying past can hide a farther one heading toward you, and the extension cannot see the farther one. When the radar switches to a nearer target, the sudden drop counts as closing.
- The radar does not show the target's type, so the status line doesn't either.

### Status

| Status | Meaning |
|---|---|
| `Radar · 38 km · closing · 72%` | The radar shows a target. The music follows it while it is closing. |
| `Radar on · no target` | The radar is on but draws no target. |
| `Radar off` | The radar is offered but off. Use **Enable radar**. |
| `Radar paused` | The tab is hidden, and the map does not draw the radar in the background. |
| `Radar unavailable` | The map shows no radar button: you are not signed in with Diia, the session expired, or the site changed. See below. |

## Building from a clone

The repository is a Bun workspace (Bun 1.3 or later). The extension's own code is in `src/`; the threat rules and music come from `@air-tough/threat-core` (`packages/threat-core`). `build.ts` bundles `src/content.js` and `src/popup.js`, shared code included, into self-contained classic scripts in `dist/`, next to `manifest.json` and `popup.html`:

```sh
bun install        # once, at the repository root
bun run build      # from the root or from apps/extension → apps/extension/dist/
```

Load `apps/extension/dist/` with **Load unpacked**. After a change, run the build again and click the reload button on the extension's card in `chrome://extensions`.

## Tests

```sh
bun test           # in apps/extension: this extension's tests; at the repository root: every workspace
```

The extension's tests cover the label parsing, radar status, the status text, and the content script running against a fake map page. The closing detection and the distance-to-intensity curve are tested in `packages/threat-core`.

## Releasing

Pushing a `v*` tag runs `.github/workflows/release.yml`. It checks that the tag matches the `version` in `manifest.json`, runs the tests, builds `air-tough-<version>.zip` and attaches it to the GitHub Release for the tag (creating the release if needed, replacing an asset of the same name if it already exists).

1. Bump `version` in `apps/extension/manifest.json`, for example to `0.2.1`, and commit.
2. Tag and push: `git tag v0.2.1 && git push origin v0.2.1`.
3. Check the workflow run and the release's assets on GitHub.

To build the same package locally, run from the repository root:

```sh
bun run package   # builds the extension, prints dist/air-tough-<version>.zip
```

The package is the build output only: `manifest.json`, `content.js`, `popup.html` and `popup.js`. The build fails if a file the manifest references is missing.

**Tag does not match the manifest.** If you pushed a tag before bumping the version, the job fails at the version check and publishes nothing. Delete the tag (`git tag -d vX.Y.Z && git push origin :refs/tags/vX.Y.Z`), bump `manifest.json`, commit, and tag again.

## Simulating a radar target

In DevTools on the map tab, paste this. It adds a stand-in radar button and label ahead of the real ones, flies a target from 300 km to 15 km over about a minute, and then removes both:

```js
(async () => {
  const trigger = Object.assign(document.createElement('button'), { className: 'mapRadarTrigger' });
  trigger.setAttribute('aria-pressed', 'true');
  trigger.style.display = 'none';
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', 'mapRadarOverlay');
  svg.style.cssText = 'position:fixed;left:-9999px;width:1px;height:1px';
  const group = document.createElementNS(svg.namespaceURI, 'g');
  group.setAttribute('class', 'mapRadarOverlay__distance');
  const label = document.createElementNS(svg.namespaceURI, 'text');
  label.setAttribute('class', 'mapRadarOverlay__label');
  group.append(label); svg.append(group);
  document.body.prepend(trigger, svg); // first in the document, so the extension reads these
  for (let km = 300; km >= 15; km -= 5) {
    label.textContent = `${km} км`;
    await new Promise((r) => setTimeout(r, 1000));
  }
  trigger.remove(); svg.remove();
})();
```

Keep the tab visible while it runs. The panel should show `closing` from the second step and the meter should climb to 100%.

## When the site changes

The extension relies on the radar markup in the map page and in `main-map/js/mapSurfaceRuntime.js` (function `On`). All of it lives at the top of `src/radar.js`:

- `SELECTORS.trigger` (`.mapRadarTrigger`): the radar button. The page sets `aria-pressed="true"` while the radar is on, and keeps the button `hidden` for users who are not signed in with Diia.
- `SELECTORS.overlay` (`.mapRadarOverlay`): the SVG the page adds to the map while the radar is on.
- `SELECTORS.distanceGroup` / `SELECTORS.label` (`.mapRadarOverlay__distance`, `.mapRadarOverlay__label`): the distance badge. The page sets `display: none` on the group when there is no target.
- The label format: `12,3 км` on the Ukrainian page, `12.3 km` on the English one (`parseDistanceKm`).

To refresh them:

1. Download the live runtime: `curl -s https://map.ukrainealarm.com/ | grep -o 'main-map/js/mapSurfaceRuntime.js[^"]*'`, then fetch that file.
2. Search for `mapRadarOverlay__label` to find the overlay's classes, and the text template next to it (`` `${…} ${o("км","km")}` ``) for the label format.
3. Search for `data-map-radar-open` in the page HTML and in the runtime for the trigger and how it sets `aria-pressed`.
4. Update `src/radar.js`, run `bun test` and `bun run build`, reload the extension, and check that the panel's distance matches the label on the map.

When the label is visible but cannot be parsed, the console shows `[air-tough] radar label not understood: …` and the status shows `no target`.
