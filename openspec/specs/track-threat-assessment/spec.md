# track-threat-assessment Specification

## Purpose

Turns the live OSINT tracks and the user's position into per-target distances, a "flying toward the user" decision for each target, and one 0–1 threat intensity that drives the web client's music, using the extension's distance-to-intensity rules.

## Requirements

### Requirement: Distance from the user to each target
For every track with a position, the web client SHALL compute the great-circle distance in kilometres from the user's position to the track's `lat`/`lng`, using a mean Earth radius of 6371 km.

#### Scenario: Target due east
- **WHEN** the user is at lat 50.45, lng 30.52 and a track is at lat 50.45, lng 31.52
- **THEN** the target's distance is about 70.9 km (within 0.5 km)

#### Scenario: Target at the user's position
- **WHEN** a track has the same coordinates as the user
- **THEN** the target's distance is 0 km

#### Scenario: Track without a position
- **WHEN** a track's `lat` or `lng` is missing or not a finite number
- **THEN** the track gets no distance and does not affect the threat intensity

### Requirement: Bearing from each target to the user
For every track with a distance, the web client SHALL compute the initial great-circle bearing from the track to the user in compass degrees in the range `[0, 360)`.

#### Scenario: User due west of the target
- **WHEN** the user is at lat 50.45, lng 30.52 and a track is at lat 50.45, lng 31.52
- **THEN** the bearing from the target to the user is about 270° (within 1°)

#### Scenario: User due north of the target
- **WHEN** the user is at lat 51, lng 30 and a track is at lat 50, lng 30
- **THEN** the bearing from the target to the user is 0° (within 1°)

### Requirement: Heading points at the user
A track SHALL count as heading at the user when it has a finite `heading` and the smallest angle between that heading and the bearing from the track to the user is 30° or less. A track without a finite heading SHALL never count as heading at the user.

#### Scenario: Heading straight at the user
- **WHEN** the bearing from a track to the user is 270° and its heading is 260°
- **THEN** the track is heading at the user

#### Scenario: Cone boundary
- **WHEN** the bearing from a track to the user is 270° and its heading is 300°
- **THEN** the track is heading at the user

#### Scenario: Outside the cone
- **WHEN** the bearing from a track to the user is 270° and its heading is 310°
- **THEN** the track is not heading at the user

#### Scenario: Wrap-around at north
- **WHEN** the bearing from a track to the user is 350° and its heading is 10°
- **THEN** the track is heading at the user

#### Scenario: No heading
- **WHEN** a track's `heading` is `null`
- **THEN** the track is not heading at the user

### Requirement: Distance falling between feed updates
For each track id, the web client SHALL apply the extension's closing rule to the track's distance from the user, measured at each new `updated` time of that track: closing once the distance falls at least 1 km below its reference, staying closing while it falls at least 1 km every 60 s, and ending when it rises 1 km above its lowest reading or stops falling for 60 s.

#### Scenario: Distance drops by a kilometre
- **WHEN** a track is 100 km from the user at one `updated` time and 98.5 km at the next, 60 s later
- **THEN** the track's distance is falling

#### Scenario: First sighting
- **WHEN** a track id appears in the feed for the first time
- **THEN** its distance is not falling

#### Scenario: Repeated snapshot of the same update
- **WHEN** successive polls return a track with the same `updated` time
- **THEN** the closing state of that track does not change

#### Scenario: Track stops closing
- **WHEN** a track's distance is falling and its next update, 60 s later, is less than 1 km nearer
- **THEN** its distance is no longer falling

#### Scenario: User moves
- **WHEN** the user's position changes
- **THEN** the closing state of every track restarts from its next update, so the jump in distance caused by the move does not count as closing

### Requirement: Flying toward the user
A track SHALL count as flying toward the user when it is heading at the user or its distance is falling.

#### Scenario: Heading only
- **WHEN** a track is seen for the first time with a heading pointing at the user
- **THEN** it is flying toward the user

#### Scenario: Distance only
- **WHEN** a track has no heading and its distance is falling
- **THEN** it is flying toward the user

#### Scenario: Neither
- **WHEN** a track's heading points away from the user and its distance is not falling
- **THEN** it is not flying toward the user

### Requirement: Per-target threat intensity
Each track with a distance SHALL get a threat intensity from the extension's rules, with "approaching" meaning flying toward the user: full at 30 km or less, zero at 300 km or more, the extension's curve between; full at 20 km or less in any direction; otherwise easing down by 0.02 per second from its last value.

#### Scenario: Approaching target in range
- **WHEN** a track 165 km from the user is flying toward the user
- **THEN** its intensity equals the extension's intensity for an approaching target at 165 km

#### Scenario: Close target passing by
- **WHEN** a track 15 km from the user is not flying toward the user
- **THEN** its intensity is 1.0

#### Scenario: Target turns away
- **WHEN** a track 25 km away had intensity 0.9 and stops flying toward the user, and 1 s passes
- **THEN** its intensity is 0.88

#### Scenario: New target not approaching
- **WHEN** a track 50 km from the user is seen for the first time and is not flying toward the user
- **THEN** its intensity is 0.0

### Requirement: Overall threat intensity
The threat intensity that drives the music SHALL be the highest per-target intensity across the current tracks, and 0.0 when there are no tracks or no user position. The target with that intensity, nearest first on ties, SHALL be the driving target.

#### Scenario: Several targets
- **WHEN** one track 60 km away is flying toward the user and another 40 km away is first seen not flying toward the user
- **THEN** the overall intensity equals the extension's intensity for an approaching target at 60 km, and the 60 km track is the driving target

#### Scenario: Far target behind a near one
- **WHEN** a track 50 km away flies past the user and a track 90 km away flies toward the user
- **THEN** the overall intensity is at least the intensity for an approaching target at 90 km

#### Scenario: Target leaves the feed
- **WHEN** the driving target is absent from the next successful snapshot
- **THEN** it no longer contributes to the overall intensity

#### Scenario: No position
- **WHEN** the user's position is unknown
- **THEN** the overall intensity is 0.0 and no target has a distance
