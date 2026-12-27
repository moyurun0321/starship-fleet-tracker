# Development notes

The hosted project kept its own Git history before this public snapshot. These dates come from the first appearance of the linked files in that history. They show when the files entered the tracker, even where later versions changed the implementation.

| Date in 2026 | What changed |
| --- | --- |
| November 19 | [Orbit calculations](../tracker/orbit.js) established the numerical basis for projecting a sequence of positions. |
| December 16 | The [HUD reader](../tracker/deck/hud.js) made it possible to read on-screen gauges separately for the ship and booster. |
| December 17 | The [tower renderer](../tracker/deck/tower.js) and [compressed geometry](../tracker/deck/pad2.gz) brought the Pad 2 model into the tracker. |
| December 21 | The [globe matcher](../tracker/deck/webcast-globe.js) added a source of geographic position when the broadcast shows coastlines. |
| December 22 | The [community relay](../worker/community.js) added a way to share numeric readings without transferring the video. |
| December 23 | The [sequential filter](../tracker/deck/webcast-filter.js) and [replay fitting](../tracker/deck/replay-fit.js) separated predictions made as data arrives from estimates refined during playback. |
| December 25 | The [launch corridor estimator](../tracker/deck/launch-corridor.js) added an approximate departure bearing from published hazard areas for a known launch pad. |

## The tower model

The Pad 2 model was built for the project from reference photos. The original modeling code defined individual steel members, the guide carriage and the trusses of each catch arm. The tracker uses a compact conversion of that model. The renderer rotates the arms about the carriage and uses a depth buffer to decide which parts pass in front of the vehicle. The [landing tests](../scripts/test-landing.mjs) check the pivot, clearance and occlusion from different viewing angles. Dimensions and motions are visual estimates.

## Reproducing the public snapshot

The original project had 150 saved versions through December 25. The public import begins at version 3.0.22 and leaves out hosting identifiers, database contents and the generated worker. Building locally uses the version in the package manifest. The resulting worker matched the deployed source build byte for byte when the snapshot was prepared.

The reference Git blob ID for the generated worker is `4766fff2b736bf2d39f8846547729156a1110a34`. After building, compare it with the output of `git hash-object worker/index.js` in a standard SHA-1 Git checkout.

The public export also updates the standalone Flight 15 benchmark to load the current globe reader’s land mask. The benchmark had been looking for an older list of exported functions and produced no usable synthetic fixes. The correction leaves its accuracy targets unchanged. The [main README](../README.md#testing-the-estimates) records the result.
