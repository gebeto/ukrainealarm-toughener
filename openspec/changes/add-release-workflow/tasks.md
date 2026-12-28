# Tasks

## 1. Packaging script

- [x] 1.1 Add `.gitignore` with `dist/` and verify `git status` does not list `dist/` after a build
- [x] 1.2 Add `scripts/package.sh` (executable): read `version` from `extension/manifest.json` with `node -p`, check that every file referenced by the manifest (content scripts, `web_accessible_resources`, `action.default_popup`) exists, then write `dist/air-tough-<version>.zip` from inside `extension/`, excluding `tests/*`, `package.json`, `README.md` and dotfiles, and replacing any existing file of that name. Verify `./scripts/package.sh` prints `dist/air-tough-0.2.0.zip`
- [x] 1.3 Verify the package contents: `unzip -l dist/air-tough-0.2.0.zip` lists exactly `manifest.json`, `content.js`, `radar.js`, `assess.js`, `ui.js`, `intensity-music.js`, `popup.html` and `popup.js` at the zip root
- [x] 1.4 Verify the missing-file check: temporarily rename `extension/radar.js`, run the script and confirm it exits non-zero naming `radar.js` and writes no zip, then restore the file
- [x] 1.5 Verify the package loads: extract the zip to a temp folder, load it with Load unpacked in Chrome and confirm there are no errors on `chrome://extensions`

## 2. Release workflow

- [x] 2.1 Add `.github/workflows/release.yml` triggered on `push` of tags `v*`, with `permissions: contents: write`, one job on `ubuntu-latest` that runs checkout and `actions/setup-node` (Node 22). Verify it passes `actionlint` (or YAML parse) locally
- [x] 2.2 Add a step that fails when `${GITHUB_REF_NAME#v}` differs from the manifest `version`, with a message naming both. Verify by running the step's shell snippet locally with `GITHUB_REF_NAME=v9.9.9` (fails) and `v0.2.0` (passes)
- [x] 2.3 Add steps `npm test` (working directory `extension/`) and `./scripts/package.sh`, the package step running only after tests pass
- [x] 2.4 Add the publish step: `gh release view` → `gh release upload --clobber` if the release exists, else `gh release create "$GITHUB_REF_NAME" <zip> --title "$GITHUB_REF_NAME" --generate-notes`, with `GH_TOKEN: ${{ github.token }}`. Verify the logic by review against the spec's "New release" and "Release drafted by hand" scenarios

## 3. Documentation

- [x] 3.1 Update the install steps in `README.md` (Ukrainian) to download `air-tough-<version>.zip` from the latest release at `https://github.com/gebeto/ukrainealarm-toughener/releases/latest`, extract it and choose the extracted folder in Load unpacked. Fix the old `ukrainealarm-boss-alert-extension` link. Verify that all links in the README point to the `ukrainealarm-toughener` repository
- [x] 3.2 Update the Install section of `extension/README.md` to mention the release zip, and add a "Releasing" section (bump `manifest.json` version, commit, `git tag vX.Y.Z && git push origin vX.Y.Z`, how to build locally with `./scripts/package.sh`, how to fix a mismatched tag). Verify the documented local command runs as written

## 4. End-to-end check

- [ ] 4.1 Bump `extension/manifest.json` to `0.2.1`, commit, push tag `v0.2.1`, and verify the workflow succeeds and release `v0.2.1` has `air-tough-0.2.1.zip` attached. Then download the zip and confirm it loads in Chrome
- [ ] 4.2 Push a deliberately mismatched tag on a throwaway commit (for example `v0.0.0-test`) and verify the job fails at the version check with no release asset uploaded. Then delete the tag and any release it created

## Workflow follow-up

- Archive the change after review. Per the project context, remove it from the archive completely afterwards.
