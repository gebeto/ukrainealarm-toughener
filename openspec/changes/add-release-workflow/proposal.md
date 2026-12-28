# Proposal

## Why

Today the only way to get the extension is GitHub's **Code → Download ZIP** on the whole repository. Users then have to find the `extension/` folder inside it, which also contains files that are not part of the extension, such as `tests/`, `package.json` and the developer README. There are no versioned builds to point people to, and nothing can be uploaded to a store later. A release built automatically from a tag gives every version one clean, tested zip to share.

## What Changes

- Add a packaging script that builds `air-tough-<version>.zip` from `extension/`. The zip contains only the files the browser loads, with `manifest.json` at its root.
- Add a GitHub Actions workflow that runs when a `v*` tag is pushed. It runs the unit tests and checks that the tag matches the version in `manifest.json`. It then builds the zip and attaches it to a GitHub Release for that tag, creating the release if it does not exist.
- Update the install steps in the user README and the developer README to download the zip from the latest release instead of the repository archive, and fix the repository link, which points to a different repo name.
- Document the release procedure (bump the version, tag, push) in `extension/README.md`.

## Capabilities

### New Capabilities
- `release-packaging`: How a versioned, installable build of the extension is produced and published: the package contents, the version check and the GitHub Release asset.

### Modified Capabilities
None. The extension's runtime behavior does not change.

## Impact

- New files: `.github/workflows/release.yml` and `scripts/package.sh`.
- Docs: `README.md` and `extension/README.md`.
- No changes to the extension code or `manifest.json`, apart from bumping its version in the normal course of each release.
- CI needs `contents: write` permission on the repository's default `GITHUB_TOKEN` to create releases. No other secrets are needed.
- Out of scope: Chrome Web Store, Edge or Firefox publishing; signing; icons and store listing assets.
