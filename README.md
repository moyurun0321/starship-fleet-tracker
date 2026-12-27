# Starship Fleet Tracker

[Replay Flight 15](https://starship.moyurun.com/?replay=15) · [Open the live tracker](https://starship.moyurun.com/) · [Read the technical notes](docs/technical-notes.md)

How much of a Starship flight can you reconstruct when the GPS feed disappears?

The tracker reads speed, altitude and mission time from a SpaceX webcast. Those numbers alone leave the ground track ambiguous. When the broadcast shows a globe, the tracker matches visible coastlines to a map of Earth to estimate the vehicle’s position. It can then fit an orbit and project the trajectory between observations.

**Try the replay.** Start with Ship 42, scrub through stage separation, then switch to the booster. Flight 15 has 2,780 archived GPS samples for the ship. The booster’s offshore return is modeled. The source label matters even when both vehicles appear on the same globe.

## How the reconstruction works

| Question | Where to look |
| --- | --- |
| What can the webcast tell us directly? | [HUD reader](tracker/deck/hud.js) matches digits and labels against normalized masks. [Capture](tracker/deck/cast.js) associates readings with a vehicle and mission clock. |
| Where is the vehicle? | [Globe matcher](tracker/deck/webcast-globe.js) compares coastlines with projected land masks. [Fusion](tracker/deck/fusion.js) checks whether other readings match the same stage and time. |
| What happens between fixes? | [Orbital mechanics](tracker/orbit.js) and the [sequential filter](tracker/deck/webcast-filter.js) propagate position and velocity under gravity, including Earth's oblateness. |
| What does the display add? | [Globe](tracker/deck/globe.js), [vehicle attitude](tracker/deck/attitude.js) and [tower](tracker/deck/tower.js) handle the camera, illustrative pose and moving catch arms. |
| How do shared replays work? | [Relay](worker/community.js) checks submitted observations. [Replay](tracker/deck/webcast-replay.js) keeps archived samples separate from live readings. |

## Run locally

Use Node.js 24 and npm. Run these commands in the repository root.

```sh
npm ci
npm run build
npm run validate
npm test
npm run dev
```

Open [the local Flight 15 replay](http://127.0.0.1:5173/?replay=15). The build generates the worker and bundles the replay, map data and models. The local preview supports read-only requests. The bundled replay works without a production database. Live telemetry, external imagery and supplemental orbit data depend on their providers. The hosted community archive requires a D1 database with the [migrations](drizzle) applied.

## Testing the estimates

A useful check on a return trajectory is whether the vehicle appears to move farther in one second than its indicated speed allows. The [Flight 16 approach test](scripts/test-approach.mjs) compares two versions of the track across 528 one-second intervals. With a 25% tolerance, the earlier track exceeded the limit 107 times. The revised track had zero violations. A smooth track can still miss the true position.

A separate [Flight 15 benchmark](scripts/validate-flight15.mjs) withholds every third orbital sample and simulates webcast pixels and rounded gauges from the remaining data. In this snapshot, the 90th-percentile horizontal error across 636 fitted forecasts at a nominal 90-minute lead was **45.46 km**. The test fails its original target of less than 30 km. Run it separately with `node scripts/validate-flight15.mjs`. This measures a synthetic experiment, and real webcast camera calibration can introduce additional errors.

## Project history and sources

Moyuru Nakamori developed this independent project with AI-assisted coding using ChatGPT and Codex. This repository contains a source snapshot of **v3.0.22** from December 25, 2026. The [development notes](docs/development.md) trace selected changes from the original project history and describe how the snapshot was verified.

The Flight 15 [recording](tracker/data/flight15.json) comes from SpaceX telemetry archived by [StarDash](https://stardash.live/). The project uses [Natural Earth](tracker/deck/earth-credit.txt) land data, [NASA Black Marble](https://science.nasa.gov/earth/earth-observatory/earth-at-night/maps/) city lights and [satellite.js](https://github.com/shashwatak/satellite-js) for SGP4. Some pad coordinates use [OpenStreetMap contributors](https://www.openstreetmap.org/copyright). Additional credits and model assumptions appear in the [flight console](tracker/deck/index.html).

This is an independent visualization for exploring flight data. It has no affiliation with SpaceX. Forecasts and illustrative poses should never be used for operational decisions.
