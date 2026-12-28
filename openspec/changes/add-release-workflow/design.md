# Design

## Context

- The extension has no build step: `extension/` is loaded as-is. Besides runtime files it holds `tests/`, `package.json` (only a `test` script, no dependencies) and a developer `README.md`.
- Tests run with `node --test "tests/*.test.mjs"`. The glob in `node --test` needs Node 21 or newer.
- The repository has no `.github/` folder and no tags yet. `manifest.json` is at version `0.2.0`.
- See proposal.md for motivation and specs/release-packaging/spec.md for the required behavior.

## Goals / Non-Goals

**Goals:**
- One script that produces the package, used both locally and in CI, so the two cannot drift apart.
- No third-party GitHub Actions beyond the official `actions/*` ones, and no npm dependencies.

**Non-Goals:**
- Automatic version bumping or changelog writing. The maintainer bumps `manifest.json` and tags by hand.
- Building on pull requests or branch pushes. A separate CI workflow for tests can come later.

## Decisions

### Trigger on tag push, not on "release published"
The workflow runs on `push` of tags matching `v*`. Pushing a tag is a single action that the spec can check against the manifest. Triggering on a release published in the UI would mean the release is already public before the tests and the version check run.
*Alternative:* `release: published`. Rejected because a broken release would be visible until the job fails.

### Packaging script: `scripts/package.sh` using `zip`
A POSIX shell script at the repository root:
1. Reads `version` from `extension/manifest.json`, using `node -p` because Node is already needed for tests.
2. Checks that every file the manifest references exists in `extension/`: the content scripts, `web_accessible_resources` and `action.default_popup`.
3. Runs `zip -r` inside `extension/` into `dist/air-tough-<version>.zip`, excluding `tests/*`, `package.json`, `README.md` and dotfiles. Any existing file of the same name is removed first.
4. Prints the output path, so CI can pick it up.

`zip` is present on GitHub's Ubuntu runners and on macOS.
*Alternative:* a Node script with an archive library. Rejected because it would add the project's first npm dependency.

### Exclude known extras instead of listing included files
New runtime modules get picked up automatically. The manifest-reference check in step 2 catches a missing file. The exclude list is short and changes rarely.
*Alternative:* an explicit allowlist of files. Rejected because it is easy to forget to update when a module is added. The spec's scenario lists the current files, which acts as the guard.

### Publish with the preinstalled `gh` CLI
The job runs `gh release view "$TAG"`. If the release exists, it runs `gh release upload "$TAG" <zip> --clobber`. Otherwise it runs `gh release create "$TAG" <zip> --title "$TAG" --generate-notes`. The job uses the default `GITHUB_TOKEN` with `permissions: contents: write`.
*Alternative:* `softprops/action-gh-release`. Rejected because it is a third-party action with write access, for something `gh` already does.

### Job outline
```
checkout -> setup-node 22 -> tag == "v"+manifest.version ? -> npm test (extension/)
         -> scripts/package.sh -> gh release create|upload
```
All steps run in one job, so a failure at any step stops the release before publishing.

## Risks / Trade-offs

- [Tag pushed before bumping `manifest.json`] → The version check fails the job with both versions in the message. The fix is to delete the tag, bump the version, commit and re-tag.
- [Re-running the workflow on the same tag replaces the asset] → This is intended (`--clobber`), so fixed builds can be re-published. Bump the version for any change users should notice.
- [A new junk file, such as a notes file, ends up in `extension/`] → It would be shipped. The exclude list includes dotfiles. Keep other non-runtime files out of `extension/`.
- [`.gitignore` does not exist] → Add `dist/` to a new `.gitignore`, so local builds are not committed.

## Migration Plan

1. Merge the workflow and script.
2. Bump `manifest.json` to `0.2.1`, commit, run `git tag v0.2.1 && git push origin v0.2.1`.
3. Check that the release has `air-tough-0.2.1.zip` and that it loads with Load unpacked.
4. Rollback: delete the release and tag, or revert the workflow file. Nothing else depends on it.
