# release-packaging Specification

## Purpose

Produces a versioned, installable zip of the extension and publishes it as a GitHub Release asset, so users can download one clean build per version instead of the whole repository.

## Requirements

### Requirement: Package contains only the extension's runtime files
The package SHALL be a zip with `manifest.json` at its root and every file the manifest loads (content script, modules, popup). It MUST NOT contain tests, `package.json`, the README or hidden files.

#### Scenario: Package layout
- **WHEN** a package is built from the repository
- **THEN** the zip root contains `manifest.json`, `content.js`, `radar.js`, `assess.js`, `ui.js`, `intensity-music.js`, `popup.html` and `popup.js`
- **AND** it contains no `tests/` folder, `package.json`, `README.md` or files whose names start with `.`

#### Scenario: Package loads in Chrome
- **WHEN** the zip is extracted and the folder is loaded with Load unpacked
- **THEN** Chrome accepts the extension without manifest or missing-file errors

### Requirement: Package is named after the manifest version
The package file SHALL be named `air-tough-<version>.zip`, where `<version>` is the `version` field of `extension/manifest.json`.

#### Scenario: Version in the file name
- **WHEN** `manifest.json` has version `0.2.1` and a package is built
- **THEN** the file is named `air-tough-0.2.1.zip`

### Requirement: Package can be built locally
Maintainers SHALL be able to build the same package on their own machine with one command, without CI.

#### Scenario: Local build
- **WHEN** a maintainer runs the packaging command from the repository root
- **THEN** `air-tough-<version>.zip` is written to the `dist/` folder

### Requirement: Release is triggered by a version tag
Pushing a git tag of the form `v<version>` SHALL start the release process for that commit. Other pushes MUST NOT create a release.

#### Scenario: Tag pushed
- **WHEN** a maintainer pushes the tag `v0.2.1`
- **THEN** the release process runs for the tagged commit

#### Scenario: Ordinary push
- **WHEN** a commit is pushed to a branch without a `v*` tag
- **THEN** no release is created or changed

### Requirement: Tag must match the manifest version
The release process MUST fail without publishing anything when the tag, without its leading `v`, differs from the `version` in `extension/manifest.json`.

#### Scenario: Mismatched tag
- **WHEN** the tag `v0.3.0` is pushed while `manifest.json` says `0.2.1`
- **THEN** the release process fails with a message naming both versions
- **AND** no release asset is uploaded

### Requirement: Tests must pass before publishing
The release process MUST run the extension's unit tests and publish nothing if any test fails.

#### Scenario: Failing test
- **WHEN** a version tag is pushed and a unit test fails
- **THEN** the release process fails and no release asset is uploaded

### Requirement: Package is attached to the GitHub Release
After the checks pass, the package SHALL be attached to the GitHub Release for the tag. The release SHALL be created if it does not exist. If it already exists, its asset of the same name SHALL be replaced.

#### Scenario: New release
- **WHEN** the checks pass for tag `v0.2.1` and no release exists for it
- **THEN** a release `v0.2.1` is created with `air-tough-0.2.1.zip` attached

#### Scenario: Release drafted by hand
- **WHEN** the checks pass for tag `v0.2.1` and a release for it already exists
- **THEN** `air-tough-0.2.1.zip` is attached to that release, replacing any previous file of the same name
