# target-feed Specification

## Purpose

Captures the live air-target updates that the alarm map page already receives over its realtime subscription and exposes them, inside the user's own browser, as normalized target records for threat assessment.

## Requirements

### Requirement: Activate only on the alarm map
The extension SHALL inject its code only into pages under `https://map.ukrainealarm.com/` and SHALL do nothing on any other site.

#### Scenario: Map page opened
- **WHEN** the user opens `https://map.ukrainealarm.com/`
- **THEN** the extension's radar reader is running once the page has loaded

#### Scenario: Other site opened
- **WHEN** the user opens any page outside `map.ukrainealarm.com`
- **THEN** no extension code is injected and no audio is created

### Requirement: Keep target data in the browser
The extension MUST NOT send the radar distance, its readings or any location to any server. It MUST NOT change the page's map behavior, except that it clicks the radar trigger when the user asks it to enable the radar.

#### Scenario: Network activity
- **WHEN** the extension is active
- **THEN** it makes no network requests of its own except loading its packaged files

#### Scenario: No unrequested interaction
- **WHEN** the extension is active and the user has not activated the extension's Enable radar control
- **THEN** the extension does not click, open, close or change any of the page's controls or dialogs

### Requirement: Read whether the radar is on
The extension SHALL find the map's radar trigger (an element with class `mapRadarTrigger`) and treat the radar as on when the trigger is pressed (`aria-pressed="true"`). If the trigger is missing or hidden, it SHALL treat the radar as unavailable.

#### Scenario: Radar enabled
- **WHEN** the radar trigger is present, visible and has `aria-pressed="true"`
- **THEN** the extension treats the radar as on

#### Scenario: Radar off
- **WHEN** the radar trigger is present and visible with `aria-pressed="false"`
- **THEN** the extension treats the radar as off and reports no distance

#### Scenario: Radar not offered
- **WHEN** the page has no radar trigger, or the trigger is hidden (for example because the user is not signed in with Diia)
- **THEN** the extension treats the radar as unavailable and reports no distance

### Requirement: Read the distance to the tracked target
While the radar is on, the extension SHALL read the radar's distance label, which the page draws on the line from the user's radar position to the nearest target, as a number of kilometers. It SHALL accept a comma or a dot as the decimal separator and the unit `км` or `km`.

#### Scenario: Ukrainian label
- **WHEN** the radar is on and its distance label is visible with the text `12,3 км`
- **THEN** the extension reads a distance of 12.3 km

#### Scenario: English label
- **WHEN** the radar is on and its distance label is visible with the text `87.5 km`
- **THEN** the extension reads a distance of 87.5 km

#### Scenario: No target drawn
- **WHEN** the radar is on but the distance label is absent or hidden
- **THEN** the extension reports no distance

#### Scenario: Label changes within a second
- **WHEN** the radar's distance label changes from `40 км` to `38,5 км`
- **THEN** the extension reads 38.5 km within 1 second

#### Scenario: Unreadable label
- **WHEN** the distance label is visible but its text is not a number followed by `км` or `km`
- **THEN** the extension reports no distance and does not break the map page

### Requirement: Report radar status
The extension SHALL report the radar status as `unavailable` (no usable trigger), `off` (trigger not pressed), `paused` (radar on but the tab is hidden, so the page does not draw it), `no target` (radar on, visible, no distance label) or `tracking` (a distance is being read).

#### Scenario: Tracking
- **WHEN** the radar is on, the tab is visible and a distance label is readable
- **THEN** the status is `tracking`

#### Scenario: Tab hidden
- **WHEN** the radar is on and the map tab is hidden
- **THEN** the status is `paused` and no distance is reported

#### Scenario: Radar turned off on the page
- **WHEN** the status is `tracking` and the user turns the radar off in the site's radar dialog
- **THEN** the status becomes `off` within 1 second

### Requirement: Enable the radar on request
When the user activates the extension's Enable radar control, the extension SHALL click the map's radar trigger once. It SHALL leave choosing a location and confirming the radar dialog to the user.

#### Scenario: User asks to enable
- **WHEN** the radar status is `off` and the user activates Enable radar
- **THEN** the extension clicks the radar trigger once and the site's radar dialog opens

#### Scenario: Radar unavailable
- **WHEN** the radar status is `unavailable`
- **THEN** the extension does not click anything
