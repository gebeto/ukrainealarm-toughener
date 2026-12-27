# threat-music Specification

## Purpose

Plays the adaptive score from `intensity-music.js` on the alarm map page, driven by the threat intensity, with controls that let the user start, mute and tune it.

## Requirements

### Requirement: Start music on a user gesture
The extension SHALL show a start control on the map page, and SHALL begin playback only after the user activates it, because browsers block audio until a user gesture.

#### Scenario: Page opened
- **WHEN** the map page loads with the extension enabled
- **THEN** a start control is visible and no audio plays yet

#### Scenario: User starts music
- **WHEN** the user activates the start control
- **THEN** music begins playing within 1 second

### Requirement: Play calm music when nothing approaches
While playing and enabled, the extension SHALL keep the music running at intensity 0 when the radar shows no approaching target within 300 km, including when the radar is off, paused or unavailable.

#### Scenario: Quiet skies
- **WHEN** music is playing and the threat intensity is 0.0
- **THEN** the calm score plays at intensity 0

#### Scenario: Radar off
- **WHEN** music is playing and the radar status is `off`
- **THEN** the calm score keeps playing at intensity 0

### Requirement: Follow the threat intensity
While playing, the music's intensity SHALL follow the threat intensity and glide to each new value instead of jumping.

#### Scenario: Target approaches
- **WHEN** the threat intensity rises from 0.2 to 0.9
- **THEN** the music intensity moves toward 0.9 over a short glide and reaches it

#### Scenario: Threat clears
- **WHEN** the threat intensity drops to 0.0
- **THEN** the music glides back to calm intensity 0

### Requirement: Pause and mute controls
The extension SHALL let the user stop the music and set its volume from the on-page control, and these choices SHALL persist across page reloads, except that playback after a reload still needs a new start gesture.

#### Scenario: Stop
- **WHEN** the user activates stop
- **THEN** audio fades out and the start control is shown again

#### Scenario: Volume persists
- **WHEN** the user sets the volume to 40% and reloads the page
- **THEN** after starting again the music plays at 40% volume

### Requirement: Enable or disable the extension
The extension SHALL provide a setting that turns the feature off. When it is off, the extension SHALL play no audio and show no on-page control.

#### Scenario: Disabled while playing
- **WHEN** the user turns the extension off while music is playing
- **THEN** audio stops and the on-page control is removed

### Requirement: Show threat status
The on-page control SHALL show the radar status and the current threat intensity. While a distance is being read, it SHALL show the distance in kilometers and whether the target is approaching.

#### Scenario: Approaching target shown
- **WHEN** the radar shows 120 km and the target is approaching
- **THEN** the control shows "120 km", that the target is approaching, and the current intensity

#### Scenario: Target not approaching
- **WHEN** the radar shows 25 km, the target is not approaching, and the threat intensity is decaying at 0.8
- **THEN** the control shows "25 km", that the target is not approaching, and intensity 80%

#### Scenario: Feed unsupported
- **WHEN** the radar status is `unavailable`
- **THEN** the control says that the map's radar is not available (for example, sign in with Diia), and the music stays at intensity 0

#### Scenario: Radar paused
- **WHEN** the radar status is `paused`
- **THEN** the control says the radar is paused while the tab is hidden

### Requirement: Offer to enable the radar
While the radar status is `off`, the on-page control SHALL show an Enable radar control. It SHALL hide the control for any other status.

#### Scenario: Radar off
- **WHEN** the radar status is `off`
- **THEN** the on-page control shows an Enable radar button

#### Scenario: Radar enabled
- **WHEN** the user completes the site's radar dialog and the radar status becomes `no target` or `tracking`
- **THEN** the Enable radar button is hidden

#### Scenario: Radar unavailable
- **WHEN** the radar status is `unavailable`
- **THEN** no Enable radar button is shown
