# Spec Delta

## MODIFIED Requirements

### Requirement: Package contains only the extension's runtime files
The package SHALL be a zip with `manifest.json` at its root and every file the manifest loads (content script, popup), taken from the extension's build output. It MUST NOT contain tests, sources that are not loaded, `package.json`, the README, build scripts or hidden files.

#### Scenario: Package layout
- **WHEN** a package is built from the repository
- **THEN** the zip root contains exactly `manifest.json`, `content.js`, `popup.html` and `popup.js`
- **AND** it contains no `tests/` or `src/` folder, `package.json`, `README.md` or files whose names start with `.`

#### Scenario: Package loads in Chrome
- **WHEN** the zip is extracted and the folder is loaded with Load unpacked
- **THEN** Chrome accepts the extension without manifest or missing-file errors

### Requirement: Package is named after the manifest version
The package file SHALL be named `air-tough-<version>.zip`, where `<version>` is the `version` field of `apps/extension/manifest.json`.

#### Scenario: Version in the file name
- **WHEN** `manifest.json` has version `0.2.1` and a package is built
- **THEN** the file is named `air-tough-0.2.1.zip`

### Requirement: Package can be built locally
Maintainers SHALL be able to build the same package on their own machine with one command, without CI. The command SHALL build the extension first, so the package never contains a stale build.

#### Scenario: Local build
- **WHEN** a maintainer runs the packaging command from the repository root
- **THEN** the extension is built and `air-tough-<version>.zip` is written to the `dist/` folder

#### Scenario: Stale build output
- **WHEN** an extension source file changed since the last build and a maintainer runs the packaging command
- **THEN** the zip contains the changed code

### Requirement: Tag must match the manifest version
The release process MUST fail without publishing anything when the tag, without its leading `v`, differs from the `version` in `apps/extension/manifest.json`.

#### Scenario: Mismatched tag
- **WHEN** the tag `v0.3.0` is pushed while `manifest.json` says `0.2.1`
- **THEN** the release process fails with a message naming both versions
- **AND** no release asset is uploaded

### Requirement: Tests must pass before publishing
The release process MUST run the unit tests of every workspace (the shared package, the extension and targets-server) and publish nothing if any test fails.

#### Scenario: Failing test
- **WHEN** a version tag is pushed and a unit test fails
- **THEN** the release process fails and no release asset is uploaded

#### Scenario: Failing shared-package test
- **WHEN** a version tag is pushed and only a test of the shared threat package fails
- **THEN** the release process fails and no release asset is uploaded
