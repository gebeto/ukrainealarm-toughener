# Spec Delta

## MODIFIED Requirements

### Requirement: Serve the web client
The server SHALL respond to `GET /` with the web client's HTML page, and SHALL serve the scripts, styles and map library assets that page loads from the same origin, so the page works with no other server and no build step.

#### Scenario: Page requested
- **WHEN** a client requests `GET /`
- **THEN** the server responds `200` with `Content-Type: text/html`

#### Scenario: Shared threat modules
- **WHEN** the page loads the distance-to-intensity, closing-detection and music modules (`/lib/assess.js`, `/lib/closing.js`, `/lib/intensity-music.js`)
- **THEN** the server responds `200` with a JavaScript content type and the same source as the files in the shared threat package

#### Scenario: Map library
- **WHEN** the page loads the map library's script and stylesheet
- **THEN** the server responds `200` for each

### Requirement: Expose only the web client's files
Besides `GET /osint`, the server SHALL serve only the web client's own files, the listed shared threat modules and the map library's assets. It MUST NOT serve other repository, server or extension files.

#### Scenario: Server source requested
- **WHEN** a client requests `GET /server.js` or `GET /package.json`
- **THEN** the server responds `404`

#### Scenario: Unlisted extension file requested
- **WHEN** a client requests `/lib/content.js`, `/lib/manifest.json`, `/lib/radar.js`, `/lib/package.json` or a path that climbs out with `..`
- **THEN** the server responds `404`

#### Scenario: Feed still served
- **WHEN** a client requests `GET /osint` after the web client routes are added
- **THEN** the response is unchanged from the existing `osint-tracks-proxy` requirements
