# Spec Delta

## Purpose

Defines how the repository is organized and driven by developers: the extension and targets-server as separate apps, the threat rules and music they share as one package, and single commands to install, test and build everything.

## ADDED Requirements

### Requirement: One install for the whole repository
Running one install command at the repository root SHALL install the dependencies of every app and package, from a single lockfile committed at the root. No app or package MUST keep a lockfile of its own.

#### Scenario: Fresh clone
- **WHEN** a developer runs the install command once at the root of a fresh clone
- **THEN** the extension, targets-server and the shared package can each be built, run and tested without another install

#### Scenario: Frozen install in CI
- **WHEN** CI installs with the lockfile frozen and no manifest has changed
- **THEN** the install succeeds without modifying the lockfile

### Requirement: Single source for shared threat code
The distance-to-intensity rules, the closing tracker and the music engine SHALL exist in exactly one place, a shared package that both the extension and targets-server depend on by name. Neither app MUST import them by a relative path into the other app's folder.

#### Scenario: Rule changed once
- **WHEN** a developer changes the distance-to-intensity curve in the shared package
- **THEN** the extension build and the web client served by targets-server both use the new curve with no copy made by hand

#### Scenario: No cross-app paths
- **WHEN** the sources and tests of either app are searched for imports
- **THEN** none reaches into the other app's folder

### Requirement: Shared package runs unbuilt in the browser
The shared package's modules SHALL be standard ES modules with no dependencies outside the package, so a browser can load them directly without a build step.

#### Scenario: Loaded by the web client
- **WHEN** the web client page imports the shared modules served by targets-server
- **THEN** they load and run in the browser with no bundling

### Requirement: One command runs every test
A single test command at the repository root SHALL run the tests of the shared package, the extension and targets-server, and SHALL exit non-zero if any test fails.

#### Scenario: All tests pass
- **WHEN** a developer runs the root test command and every test passes
- **THEN** the command exits 0 after running the tests of all three workspaces

#### Scenario: One test fails
- **WHEN** a test in any one workspace fails
- **THEN** the root test command exits non-zero and names the failing test

### Requirement: Extension is built into a loadable folder
A build command SHALL produce a folder containing `manifest.json` and every file the manifest references, with the shared code included, that Chrome accepts with Load unpacked.

#### Scenario: Build then load
- **WHEN** a developer runs the build command and loads the output folder with Load unpacked
- **THEN** Chrome accepts the extension without manifest or missing-file errors, and on the alarm map it behaves as before the change

#### Scenario: Content script is self-contained
- **WHEN** the built content script runs on the alarm map
- **THEN** it loads no other extension file at runtime, and the manifest declares no web-accessible resources

### Requirement: Server starts from the repository root
The targets-server SHALL be startable from the repository root with one command, as well as from its own folder, and SHALL keep its `PORT` and `HOST` settings.

#### Scenario: Start from root
- **WHEN** a developer runs the server start command at the repository root with `PORT=4000`
- **THEN** the server listens on port 4000 and serves `/` and `/osint`
