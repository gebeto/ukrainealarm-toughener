# server-supervision Specification

## Purpose

Lets a developer or host run the targets-server as a supervised background process from a config file committed to the repository, so it keeps running after crashes and terminal exits.

## Requirements

### Requirement: Start the server from the committed config
The repository SHALL contain a pboss config file at its root that defines an app named `targets-server`. Running `pboss start` with no arguments at the repository root SHALL start the targets-server in the background under Bun, from the `apps/targets-server` folder.

#### Scenario: One-command start
- **WHEN** a developer with pboss installed runs `pboss start` at the repository root after `bun install`
- **THEN** pboss lists a running process named `targets-server`
- **AND** `http://localhost:3000/` serves the web client and `http://localhost:3000/osint` serves the feed

#### Scenario: Manage by name
- **WHEN** the developer runs `pboss stop targets-server`, then `pboss start targets-server`
- **THEN** the server stops accepting connections, then accepts them again on the same port

### Requirement: Restart after a crash
The supervised targets-server SHALL be restarted automatically when its process exits unexpectedly.

#### Scenario: Process killed
- **WHEN** the running targets-server process is killed with SIGKILL
- **THEN** pboss starts it again and `/osint` answers again within a few seconds

### Requirement: Keep the server's listen settings
The supervised server SHALL listen on port `3000` on all interfaces by default, the same defaults as `bun run start:server`, and SHALL use `PORT` and `HOST` when they are set in `apps/targets-server/.env`. A `PORT`/`HOST` in the shell running `pboss start` is not reliable, because pboss starts the server with its daemon's environment.

#### Scenario: Default settings
- **WHEN** the server is started through pboss with no `PORT` or `HOST` set
- **THEN** it listens on `0.0.0.0:3000`

#### Scenario: Custom port
- **WHEN** `apps/targets-server/.env` contains `PORT=4000` and the server is started or restarted through pboss
- **THEN** it listens on port `4000` and serves `/` and `/osint`

### Requirement: Server output is captured
The supervised server's startup and error output SHALL be available through pboss logs under the app name.

#### Scenario: Startup URLs in logs
- **WHEN** the developer runs `pboss logs targets-server` after a start
- **THEN** the output contains the `targets server listening on` line and the local URL
