# targets-web-client Specification

## Purpose

A browser page served by targets-server that locates the user, follows every live OSINT target on a map, shows which ones are flying toward the user, and plays threat music driven by the nearest danger.

## Requirements

### Requirement: Use the browser's location
The web client SHALL ask for the user's position through browser geolocation, follow position updates while the page is open, and use the latest position for all distance calculations.

#### Scenario: Permission granted
- **WHEN** the user opens the page and allows location access
- **THEN** the map centres on the user's position and shows a marker there

#### Scenario: Position changes
- **WHEN** the browser reports a new position
- **THEN** the user's marker moves and target distances are recomputed from the new position within 1 second

### Requirement: Place the location by hand
When geolocation is denied, unavailable or fails, the web client SHALL let the user set their position by clicking the map, and SHALL remember that position in the browser across reloads. A manual position SHALL be used only while no geolocation position is available.

#### Scenario: Permission denied
- **WHEN** the user denies location access
- **THEN** the status says location is needed and asks the user to click the map to set it

#### Scenario: Pin placed
- **WHEN** geolocation is unavailable and the user clicks the map
- **THEN** the user's position is set to the clicked point and distances are computed from it

#### Scenario: Reload after placing a pin
- **WHEN** the user placed a pin and reloads the page without granting geolocation
- **THEN** the pin's position is used again

### Requirement: Keep the location in the browser
The web client MUST NOT send the user's position to targets-server or to any other service. Requests for target data SHALL carry no position.

#### Scenario: Polling the feed
- **WHEN** the web client requests target data
- **THEN** the request is `GET /osint` with no location in its URL, headers or body

### Requirement: Poll the target feed
The web client SHALL fetch `GET /osint` in JSON format when it starts and then every 10 seconds, and update targets, distances and intensity from each successful response.

#### Scenario: Regular update
- **WHEN** the page is open
- **THEN** it requests `/osint` about every 10 seconds

#### Scenario: Feed error
- **WHEN** a request to `/osint` fails or returns a non-2xx status
- **THEN** the status shows that the feed could not be reached, and the last successful targets stay in use

#### Scenario: Feed down for long
- **WHEN** no request has succeeded for 2 minutes
- **THEN** the targets are cleared, the overall intensity becomes 0.0, and the status says the feed is unavailable

### Requirement: Show targets on a map
The web client SHALL show a map with the user's position and every current target at its position, each target marked so its heading is visible, its recent path drawn when the feed provides one, targets flying toward the user visually distinct from the rest, and a line from the user to the driving target.

#### Scenario: Targets drawn
- **WHEN** a snapshot with three tracks arrives
- **THEN** the map shows three target markers at their positions

#### Scenario: Approaching target highlighted
- **WHEN** a target is flying toward the user
- **THEN** its marker is styled differently from targets that are not

#### Scenario: Driving target line
- **WHEN** a driving target exists
- **THEN** the map draws a line from the user to it, labelled with its distance in km

#### Scenario: Target gone
- **WHEN** a target is absent from the next successful snapshot
- **THEN** its marker and path are removed from the map

### Requirement: List targets by distance
The web client SHALL show a list of the current targets sorted by distance from the user, nearest first. Each entry SHALL show the target's kind or label when the feed provides one, its distance in km, and whether it is flying toward the user.

#### Scenario: Sorted list
- **WHEN** targets are 120 km, 35 km and 300 km from the user
- **THEN** the list shows them in the order 35 km, 120 km, 300 km

#### Scenario: Selecting an entry
- **WHEN** the user clicks a list entry
- **THEN** the map pans to that target

### Requirement: Show threat status
The panel SHALL show a status line and a meter with the overall intensity as a percentage. While a driving target exists, the status SHALL include its distance and whether it is flying toward the user, and the number of targets flying toward the user.

#### Scenario: Approaching target
- **WHEN** the driving target is 38 km away and flying toward the user, two targets are flying toward the user, and the intensity is 0.72
- **THEN** the status shows 38 km, that it is flying toward the user, 2 toward the user, and 72%

#### Scenario: Quiet skies
- **WHEN** no target has an intensity above 0.0
- **THEN** the status shows the number of targets tracked and 0%

#### Scenario: No location yet
- **WHEN** the user's position is unknown
- **THEN** the status says a location is needed and the meter shows 0%

### Requirement: Start music on a user gesture
The web client SHALL show a start control and SHALL begin playback of the threat music only after the user activates it. A stop control SHALL fade the music out.

#### Scenario: Page opened
- **WHEN** the page loads
- **THEN** a start control is visible and no audio plays yet

#### Scenario: User starts music
- **WHEN** the user activates the start control
- **THEN** music begins within 1 second at the current overall intensity

#### Scenario: Stop
- **WHEN** the user activates stop
- **THEN** audio fades out and the start control is shown again

### Requirement: Music follows the overall intensity
While playing, the music SHALL glide to each new overall intensity, rising over about 1.5 s and falling over about 4 s, and SHALL keep playing the calm score at intensity 0 when nothing threatens.

#### Scenario: Target approaches
- **WHEN** the overall intensity rises from 0.2 to 0.9
- **THEN** the music moves to 0.9 over a short glide

#### Scenario: Threat clears
- **WHEN** the overall intensity drops to 0.0
- **THEN** the music glides back to the calm score and keeps playing

### Requirement: Volume persists
The web client SHALL let the user set the music volume and SHALL remember it in the browser across reloads.

#### Scenario: Volume remembered
- **WHEN** the user sets the volume to 40% and reloads the page
- **THEN** the volume control shows 40% and, after starting again, the music plays at 40%

### Requirement: Not an official warning
The page SHALL state visibly that it is an audio aid only and not an official air-raid warning.

#### Scenario: Disclaimer shown
- **WHEN** the page loads
- **THEN** a notice says to always follow official air-raid alerts
