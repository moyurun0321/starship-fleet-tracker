# Tracking methods and replay tests

Run the commands below from the repository root after building. Version numbers refer to when features were introduced.

## SpaceX timing in v3.0.0

The console checks GPS every five seconds while automatic updates are active, regardless of the mission page tracker flag. It checks upcoming launches every two minutes when none are listed, every 30 seconds with a mission listed and every five seconds during the final hour or a hold. Official timing and mission pages are matched by flight slug and correlation ID. The clock distinguishes an open window, a hold, and a target reached without a liftoff observation.

Open the mission clock for official webcast links and an estimated corresponding Flight 15 time. Schedules supply approximate phase boundaries and optional return reminders. A return checkpoint does not trigger a diversion. The historical ascent model can use published Max Q, stage separation and engine cutoff to align the reference. Only Webcast excludes historical positions.

Run `node scripts/test-spacex-clock.mjs` and `node scripts/test-mission-integration.mjs` to exercise the feed handling. The clock test can also read a local JSON object keyed by flight number with SpaceX mission page responses as values.

## Community sharing and replays in v2.3.0

**Live feed** automatically follows the most recent live community flight when a fresh ship GPS position is unavailable. A donor opts in under **Webcast** while sharing a browser tab. Disconnecting, an unknown mission or switching flights clears consent. The sender transmits only validated numeric telemetry, a flight number and a phase code. Local files, video, audio and observing locations stay private. Click **Contribute** only if you want to publish readings. The control appears next to Webcast callouts for a qualifying live capture, or for a uniquely identified past broadcast when there is no active launch. A countdown hold never submits samples. Archive contributions are collected from the source tab and cannot enter live telemetry or overwrite an original live reading. A random session number groups contributions for just that opt-in.

New flights use the launch list and timing feed to verify their clocks. A published window without an exact time allows a provisional zero derived from webcast mission time within the window. The server locks the clock per flight and rejects contributions more than 3 s ahead or 90 s behind. If it cannot establish a launch time, sharing waits. For new missions the viewer checks pairs within a single session and phase, uses a consensus of compatible orbital estimates, and can bridge a brief dropout for up to 40 s. The HUD reader currently supports two-digit numbers, with storage for mission seconds below 86,400.

**Replay past flight** plays GPS and community recordings in the flight console. The webcast route is `/?replay=N` and the catalog is `/archive/data?flights=1`. Old archive links redirect to the selected flight or the replay menu. The console uses an overview plus detailed samples around the cursor. The clock stays within recorded coverage. Missing positions and recording gaps are distinct. No replay readings enter the live relay or GPS history.

Run the tests in `scripts/test-numbered-relay.mjs`, `scripts/test-sharing-client.mjs`, `scripts/test-picker.mjs` and `scripts/test-archive-player.mjs` with Node. The relay tests apply all migrations in memory and mock the timing feeds.

## Webcast position

Use **Sync with past flights** to follow a matched GPS or community recording at the clock shown in a linked webcast. A missing or conflicting number cannot start a new match. The fullscreen arc and clock dialog use the identified flight’s published timeline. Nearby events have markers and the clock opens the full list. Flight 15 and Flight 16 have bundled timelines for offline use. The short stage separation illustration and Flight 16 booster return are for display only. They do not supply observations. Auto detects compatible two-digit flight labels. A new flight number from 17 onward requires two different clock readings. A unique scheduled launch matching the clock within three minutes can identify a live tab. With no identity the observations remain in memory for this capture. On later flights the tracker infers phases from gauges, checks for matching burn milestones and keeps separate observations by flight and coast segment. An unidentified destination has no tower or Flight 15 route.

Use **Orbit only · other flights** to force an unpowered orbital coast with a compatible HUD. This capture stays separate from the Flight 15 and 16 observation books. Stop before a burn or a mission change.

The full globe reader matches projected coastlines. When the inset layout matches, it combines up to nine subpixel readings of one image and applies a calibration from Flights 13 and 14. These readings produce one observation per mission second. The sequential orbital filter needs six good fixes spanning at least 150 seconds. It combines the measurements with rounded gauges, Earth rotation and J2 gravity. It can use gauges alone for up to 120 seconds. A separate long-arc fit can remain available beyond that window. Neither projected positions nor the optional Starbase return estimate are written to the observation book.

The Starbase option assumes a nominal Flight 15 or 16 return. Below 56 km and 4,750 m/s, a compatible inset is blended into the gauge-aligned Flight 15 track. The measured displacement is filtered over 14 s and its weight decreases smoothly with remaining ground range. A large disagreement lasting more than 3 s releases the route. This route cannot independently establish catch accuracy. Disable the option for an independent globe reading. A diversion suspends the estimate.

Run `node scripts/test-webcast-filter.mjs`, `node scripts/test-optics.mjs`, `node scripts/test-phases.mjs` and `node scripts/test-linked.mjs` for local regression checks. With the separate 33-frame Flight 15 dataset, `node scripts/replay-webcast.mjs /path/to/frames` scores locked predictions against the archive. Its input is 1920 × 1080 grayscale, one byte per pixel, in named .norm files. It reports horizontal errors only. The small replay does not validate dense live streams, all graphics layouts, or the return to the tower.

## Landing comparison

The flight comparisons are development checks only. They are separate from the flight console.

Run `node scripts/test-approach.mjs` to replay the production return model on the chronological Flight 16 archive. The fixture contains mission seconds, altitude in m, speed in m/s and archived vehicle coordinates in degrees when available. The v2.0.0 output is frozen in `tracker/data/landing.json`. The first fixture row supplies the preceding second for the first motion check. The test verifies all 532 new positions and checks the 528 contiguous one-second intervals against the speed gauge. Run `node scripts/test-flight-label.mjs`, `node scripts/test-profiles.mjs` and `node scripts/test-linked.mjs` to exercise future labels, mission switching, independent storage and flight phase detection.

## Flight 16 optical and orbital fallbacks

The webcast reader requests tab audio only with Webcast callouts selected. The video track must report a browser tab and be accompanied by one live audio track. The site disables microphone access. A worklet sends overlapping mono frames to a dedicated on-device Whisper Tiny English worker. The first run downloads Transformers.js 3.8.1 and model files. Only a review card can be generated. No audio, text, or recognition result enters telemetry, CSV, local storage or navigation. Test speech model uses generated silence.

[SpaceX's planned checks](https://www.spacex.com/launches/starship-flight-16/) are T+01:27:36 for Early Hawaii, T+07:02:53 for Mid Chile and T+20:38:32 for Final Hawaii. With callouts enabled, the linked Flight 16 clock can remind you one minute ahead. Speech cues distinguish a check, continued orbital flight, a selected destination and deorbit ignition. Destination alerts require the place to be spoken. An ambiguous orbital burn near the planned deorbit gets a separate review alert. The clock cannot select an outcome.

The separate GET /orbit-sources endpoint caches [CelesTrak](https://celestrak.org/NORAD/documentation/sup-gp-queries.php) for two hours and the [public Starlink manifest](https://api.starlink.com/public-files/ephemerides/MANIFEST.txt) sample for 15 minutes during a possible deployment. Flight 16's filed G31-3 representative state is treated as an early coast proxy. The reference epoch is 3711.81 seconds after the December 21, 2026 window opening. The tracker drops the estimate if the filing is unavailable, the window does not match, or the countdown is held. No orbital elements are bundled into production.

In coast, matching elements are propagated using SGP4 with Earth rotation evaluated at each sample. Over the final 45 minutes of the first three hours, the payload phase fades out. After that, the filed orbital plane constrains only the cross-track coordinate. The along-track location follows Flight 15 timing and can drift substantially. The constraint fades before the planned deorbit. Webcast altitude and speed override the model when readable. The hybrid track remains an estimate. Require an exact STARSHIP-16 catalog object for standalone SGP4 display. A time-aligned webcast can sustain its own proxy after the scheduled window closes. No payload product establishes liftoff or changes a GPS fix.

For G31-3, new 40xxx names or temporary designations only select a bounded sample. The MEME parser uses the first UTC state in each file, rotates J2000 positions into the Earth-fixed frame, and compares motion, inclination, altitude, epoch and distance with the expected deployment. At least two distinct compatible ephemerides may shift the model phase by up to 3 seconds. This heuristic can miss the relevant group. It is neither a positive identification nor a validated uncertainty bound. It expires before late coast, deorbit and landing. Data and settings shows source availability.

Run node scripts/test-callouts.mjs and node scripts/test-orbit-sources.mjs for deterministic tests. Build before starting the developer preview. No external services are needed for the mock tests.
