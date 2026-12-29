# osint-tracks-proxy Specification

## Purpose

Serves the live alerts.in.ua OSINT tracks feed (MessagePack with obfuscated coordinates) over HTTP as plain, decoded JSON so ordinary web clients can consume it.

## Requirements

### Requirement: Serve decoded tracks as JSON
The server SHALL expose `GET /osint` which fetches the current upstream snapshot from `https://api.alerts.in.ua/v4/tracks/osint.mp`, decodes and de-obfuscates it, and responds `200` with `Content-Type: application/json` containing `at` (ISO-8601 time), `seq`, `src`, `kinds`, `dr`, `count`, and `tracks`.

#### Scenario: Successful fetch
- **WHEN** a client requests `GET /osint` and the upstream returns a valid snapshot
- **THEN** the server responds `200` with a JSON object whose `tracks` array has one entry per upstream track and whose `count` equals the length of `tracks`

#### Scenario: Coordinates are de-obfuscated
- **WHEN** the upstream snapshot is obfuscated (`ob === 1`)
- **THEN** every track in the response has `lat`/`lng` in decimal degrees identical to what the existing offline decoder produces for the same bytes

### Requirement: Fresh data per request
The server SHALL fetch the upstream feed anew for each `GET /osint` request and SHALL NOT serve a previously fetched snapshot.

#### Scenario: Two sequential requests
- **WHEN** a client makes two requests to `GET /osint`
- **THEN** the server performs two upstream fetches

### Requirement: GeoJSON output format
The server SHALL return the decoded tracks as a GeoJSON `FeatureCollection` when the request includes `format=geojson`, with position, path, and predicted-position features per track.

#### Scenario: GeoJSON requested
- **WHEN** a client requests `GET /osint?format=geojson`
- **THEN** the server responds `200` with a JSON object where `type` is `FeatureCollection` and `features` is an array

#### Scenario: Unknown format value
- **WHEN** a client requests `GET /osint?format=xml`
- **THEN** the server responds `400` with a JSON body containing an `error` message

### Requirement: Upstream failure reporting
The server SHALL respond `502` with a JSON body `{ "error": <message> }` when the upstream request fails, returns a non-2xx status, or returns a payload that cannot be decoded, and SHALL keep serving subsequent requests.

#### Scenario: Upstream returns non-2xx
- **WHEN** the upstream responds with status `503`
- **THEN** the server responds `502` with a JSON `error` that mentions the upstream status

#### Scenario: Upstream unreachable
- **WHEN** the upstream request fails with a network error or times out
- **THEN** the server responds `502` with a JSON `error`

#### Scenario: Undecodable payload
- **WHEN** the upstream responds `200` with bytes that are not a valid snapshot
- **THEN** the server responds `502` with a JSON `error`

### Requirement: Configurable listen port
The server SHALL listen on the port given by the `PORT` environment variable, defaulting to `3000` when it is unset.

#### Scenario: Default port
- **WHEN** the server starts without `PORT` set
- **THEN** it accepts HTTP connections on port `3000`

#### Scenario: Custom port
- **WHEN** the server starts with `PORT=8080`
- **THEN** it accepts HTTP connections on port `8080`

### Requirement: Listen on all interfaces by default
The server SHALL bind to `0.0.0.0` (all IPv4 interfaces) when the `HOST` environment variable is unset, and SHALL bind to the address given in `HOST` when it is set.

#### Scenario: Default bind address
- **WHEN** the server starts without `HOST` set
- **THEN** it accepts HTTP connections on every IPv4 interface of the machine, including its local network address

#### Scenario: Custom bind address
- **WHEN** the server starts with `HOST=127.0.0.1`
- **THEN** it accepts HTTP connections on `127.0.0.1` only and refuses them on the machine's local network address

### Requirement: Report local and network URLs at startup
Once listening, the server SHALL print a local URL `http://localhost:<port>/` and one `http://<ip>:<port>/` URL for every non-internal IPv4 address of the machine. When bound to a specific `HOST` other than a wildcard address (`0.0.0.0` or `::`), it SHALL print only the URL for that host.

#### Scenario: Machine with one LAN address
- **WHEN** the server starts on port `3000` with default `HOST` on a machine whose non-internal IPv4 address is `192.168.1.23`
- **THEN** the startup output contains `http://localhost:3000/` and `http://192.168.1.23:3000/`

#### Scenario: Internal and IPv6 addresses skipped
- **WHEN** the machine also has the loopback address `127.0.0.1` and IPv6 addresses
- **THEN** no network URL is printed for the loopback or IPv6 addresses

#### Scenario: No network interface
- **WHEN** the machine has no non-internal IPv4 address
- **THEN** the server prints the local URL and states that no network address was found

### Requirement: Report public URL at startup
After it starts listening, the server SHALL look up the machine's public IPv4 address once and print `http://<public-ip>:<port>/`, noting it is reachable only if the port is open or forwarded to this machine. The lookup SHALL NOT delay accepting connections and SHALL time out within 5 seconds.

#### Scenario: Lookup succeeds
- **WHEN** the public IP service answers `203.0.113.5` and the port is `3000`
- **THEN** the startup output contains `http://203.0.113.5:3000/` with the port-forwarding note

#### Scenario: Lookup fails
- **WHEN** the public IP service is unreachable, times out, responds non-2xx, or answers something that is not an IP address
- **THEN** the server prints that the public address is unavailable with the reason, and keeps running and serving requests

#### Scenario: Server serves before lookup completes
- **WHEN** a client requests `GET /osint` while the public IP lookup is still pending
- **THEN** the request is served normally

#### Scenario: Lookup skipped for a specific host
- **WHEN** the server starts with `HOST` set to an address other than `0.0.0.0` or `::`
- **THEN** no public IP lookup is made

### Requirement: Heading-oriented triangle position markers
In the GeoJSON output, the `role: "position"` feature of a track with a finite numeric `heading` SHALL have `Polygon` geometry. The polygon is an isosceles triangle centred on the track position. Its apex points along `heading` (compass degrees, clockwise from north), so the triangle shows the object's front and direction of travel.

#### Scenario: Track with a heading
- **WHEN** GeoJSON is produced for a track with `heading` 90 at lat 50, lng 30
- **THEN** its `position` feature has `Polygon` geometry with one closed linear ring of 4 positions (the first equals the last), and the apex vertex has latitude ≈ 50 and longitude > 30 (it points east)

#### Scenario: Apex follows the heading
- **WHEN** GeoJSON is produced for a track with heading `h`
- **THEN** the initial bearing from the track position to the triangle's apex is `h` (within 1°), and the two base vertices sit symmetrically at `h + 140°` and `h − 140°`, all three about 2000 m from the track position

#### Scenario: Ring winding
- **WHEN** a triangle position feature is produced
- **THEN** its exterior ring is counter-clockwise, as RFC 7946 requires

#### Scenario: Track without a heading
- **WHEN** GeoJSON is produced for a track whose `heading` is `null`, missing, or not a finite number
- **THEN** its `position` feature keeps `Point` geometry at `[lng, lat]`

### Requirement: Rotation property on position features
Every `role: "position"` GeoJSON feature SHALL carry a `rotation` property. It is the track heading in degrees, normalised to the range `[0, 360)`, or `null` when the track has no finite heading. Clients can rotate their own symbol with it.

#### Scenario: Heading within range
- **WHEN** a track has `heading` 231
- **THEN** its `position` feature has `rotation` 231

#### Scenario: Heading outside range
- **WHEN** a track has `heading` 370 or −90
- **THEN** its `position` feature has `rotation` 10 or 270 respectively

#### Scenario: No heading
- **WHEN** a track has no finite `heading`
- **THEN** its `position` feature has `rotation` `null`

### Requirement: Non-position GeoJSON features unchanged
The triangle marker SHALL replace only `position` geometries. `path` features SHALL stay `LineString`s that end at the track's centre position, `predicted` features SHALL stay `Point`s, and the JSON summary format SHALL NOT change.

#### Scenario: Path and predicted features
- **WHEN** GeoJSON is produced for a track with a path and a predicted position
- **THEN** the `path` feature is a `LineString` whose last coordinate is `[lng, lat]` of the track, and the `predicted` feature is a `Point`

### Requirement: Serve the web client
The server SHALL respond to `GET /` with the web client's HTML page, and SHALL serve the scripts, styles and map library assets that page loads from the same origin, so the page works with no other server and no build step.

#### Scenario: Page requested
- **WHEN** a client requests `GET /`
- **THEN** the server responds `200` with `Content-Type: text/html`

#### Scenario: Shared threat modules
- **WHEN** the page loads the extension's distance-to-intensity, closing-detection and music modules
- **THEN** the server responds `200` with a JavaScript content type and the same source as the files in `extension/`

#### Scenario: Map library
- **WHEN** the page loads the map library's script and stylesheet
- **THEN** the server responds `200` for each

### Requirement: Expose only the web client's files
Besides `GET /osint`, the server SHALL serve only the web client's own files, the listed shared extension modules and the map library's assets. It MUST NOT serve other repository or server files.

#### Scenario: Server source requested
- **WHEN** a client requests `GET /server.js` or `GET /package.json`
- **THEN** the server responds `404`

#### Scenario: Unlisted extension file requested
- **WHEN** a client requests the extension's `content.js` or `manifest.json` through the shared-module path
- **THEN** the server responds `404`

#### Scenario: Feed still served
- **WHEN** a client requests `GET /osint` after the web client routes are added
- **THEN** the response is unchanged from the existing `osint-tracks-proxy` requirements
