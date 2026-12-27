# threat-assessment Specification

## Purpose

Decides which live targets are flying toward the user's location and turns the nearest approaching target's distance into one 0–1 threat intensity that drives the music.

## Requirements

### Requirement: Map distance to threat intensity
The threat intensity SHALL come from the radar distance while the target is approaching and within 300 km: 1.0 at 30 km or less, 0.0 at 300 km or more, and between them a smooth value that never decreases as the distance falls. When the radar distance is 20 km or less, the intensity SHALL be 1.0 whether or not the target is approaching. When there is no radar distance, or the target is farther than 20 km and not approaching, the intensity SHALL be 0.0.

#### Scenario: Close target
- **WHEN** the target is approaching and the radar distance is 20 km
- **THEN** the threat intensity is 1.0

#### Scenario: Far target
- **WHEN** the target is approaching and the radar distance is 300 km or more
- **THEN** the threat intensity is 0.0

#### Scenario: Mid-range target
- **WHEN** the target is approaching and the radar distance is 165 km
- **THEN** the threat intensity is strictly between 0.0 and 1.0, and greater than the intensity at 200 km

#### Scenario: Several targets
- **WHEN** several targets are on the map and the radar is drawing its line to the nearest one, 80 km away and approaching
- **THEN** the threat intensity is computed from 80 km, the distance the radar shows

#### Scenario: Close target flying away
- **WHEN** the radar distance is 25 km but the target is not approaching
- **THEN** the threat intensity is 0.0

#### Scenario: Very close target not approaching
- **WHEN** the radar distance is 10 km and the target is not approaching
- **THEN** the threat intensity is 1.0

#### Scenario: Proximity floor boundary
- **WHEN** the target is not approaching and the radar distance is exactly 20 km
- **THEN** the threat intensity is 1.0

#### Scenario: No radar distance
- **WHEN** the radar status is anything other than `tracking`
- **THEN** the threat intensity is 0.0

### Requirement: Re-assess continuously
The extension SHALL recompute the threat intensity whenever the radar status or distance changes, and at least once every second while the map is open.

#### Scenario: Target disappears
- **WHEN** the radar stops showing a distance label
- **THEN** the threat intensity becomes 0.0 within 1 second

### Requirement: Classify approach from the radar distance
The target SHALL count as approaching once the radar distance has fallen by at least 1 km below a reference reading, and SHALL keep counting while it falls by at least 1 km every 60 s. It SHALL stop counting when the distance rises 1 km above its lowest recent reading or stops falling for 60 s. A gap of 3 s or less with no radar distance SHALL NOT change the approaching state or the reference reading; only a longer gap counts as showing none.

#### Scenario: Closing in
- **WHEN** the radar distance goes from 120 km to 119 km over successive readings
- **THEN** the target is approaching

#### Scenario: First reading
- **WHEN** the radar shows a distance for the first time, or again after showing none for more than 3 s
- **THEN** the target is not approaching until the distance has fallen by at least 1 km

#### Scenario: Short gap in the radar distance
- **WHEN** the target is approaching, the radar distance disappears for 1 s, and then shows again at a value within 1 km of its lowest reading
- **THEN** the target is approaching as soon as the distance shows again

#### Scenario: Drop measured across a short gap
- **WHEN** the radar shows 100 km, shows no distance for 2 s, and then shows 99 km
- **THEN** the target is approaching

#### Scenario: Small jitter
- **WHEN** the radar distance moves between 80.0 km and 80.6 km
- **THEN** the approaching state does not change

#### Scenario: Turning away
- **WHEN** the target is approaching at a lowest reading of 50 km and the distance rises to 51 km
- **THEN** the target is no longer approaching

#### Scenario: Holding distance
- **WHEN** the target is approaching and the radar distance then falls by less than 1 km over 60 s
- **THEN** the target is no longer approaching

#### Scenario: Radar switches to a nearer target
- **WHEN** a new target appears nearer than the tracked one and the radar distance drops from 140 km to 90 km
- **THEN** the target is approaching

### Requirement: Use the radar's location
The extension SHALL measure threat only from the location the user set in the map's radar. It SHALL NOT ask for browser geolocation or keep a location of its own.

#### Scenario: Location set in the radar
- **WHEN** the user sets their position in the site's radar dialog
- **THEN** the distances the extension reads are measured from that position, and the extension itself requests no geolocation permission
