# Tideline → TO//FLOW roadmap

Phase 1 shipped in [PR #1](https://github.com/oscoDOTblog/atos-bfcm/pull/1). Phase 2A shipped in [PR #2](https://github.com/oscoDOTblog/atos-bfcm/pull/2). Phase 2B shipped in [PR #3](https://github.com/oscoDOTblog/atos-bfcm/pull/3). Phase 2C shipped in [PR #4](https://github.com/oscoDOTblog/atos-bfcm/pull/4) and Phase 3A in [PR #5](https://github.com/oscoDOTblog/atos-bfcm/pull/5). Phase 3A.5 addresses rail feel and controls before the Phase 3B challenges.

| Phase | Scope | Ready when |
| --- | --- | --- |
| 1 · Sunset Pier | Merged. IWSDK park, keyboard and touch, free skate, 90-second attack, optional presence and experimental WebXR. | Keep the opening boost, three-chip route, two-way rail approach and mode switching playable. |
| 2A · Rider control | Merged. Timed kicks, drag, braking, tuck speed, carving, charged pops, short landing buffer and edge grace. Straight rails get a first pass at approach prediction, drag and exits. | Tests reproduce isolated speed and jump references. Players can distinguish a tap from a full charge, follow the center line and leave a slide without immediately snapping back. |
| 2B · Terrain and landings | Merged. Static triangle meshes over the pier height field, a bridge and underpass, capsule sweeps, weighted contact probes, slope momentum, pumping, crest release, touchdown alignment and compression. | A slow rider follows a crest and a fast rider clears it. A bank-to-flat landing preserves plausible speed. A bridge can be ridden over and passed under. No clipping on a high-speed approach. |
| 2C · Continuous lines | PR #4. Connected and sloped rails, curved coping, late approach checks, rail gaps, twin bowls, wallplants, spine transfers and recovery. [Practice starts](../README.md#try-continuous-lines) make the lines repeatable. | A rider can carve a bowl, transfer to another rail or deliberately miss it. An obstruction or short runout prevents a forced catch. A missed line has a playable recovery. |
| 3A · Trick decisions and scoring | Merged. [Trick Session](../README.md#trick-session) adds player-controlled flips, late flips, grabs, spins, manuals, three rail families, held scoring, repeat penalties and combo banking. | Short flights truncate tricks cleanly. Five identical kickflips earn 550 under the new rules. The current 90-second leaderboard stays separate. |
| 3A.5 · Rail feel and control | [Mechanics audit](rail-feel.md). Close slow and angled misses, add physical catches, low roll-ons, neutral regrinds, touch cruise and the missing flip and grab choices. | All 20 centered approaches catch. A steering tap preserves the line. A sustained turn misses, a sideways pop exits and a wall blocks the catch. Compare both practice lines by hand. |
| 3B · Objectives and progression | Next. Build a short timed route and a one-minute points challenge first. Follow with gaps, delivery routes, scavenger hunts, unlocks and local bests. | Checkpoint order and individual deadlines work. A score earned just before time expires counts before banking. A completed run survives reload. |
| 4 · Social and presentation | Private rooms, shared challenges, customization, music, environmental animation and rider IK. | Two clients can join, ride, see trick poses, finish a challenge and reconnect without mixing up scores. |

## What carries over to XR

Keep the 120 Hz fixed step and engine-independent motion code. The 50 Hz reference is useful for checking the equations. Changing the host clock would also affect every existing timer and pose update. Feed real elapsed time into the accumulator and measure simulation cost, dropped frames and latency on Quest as each phase lands.

Keep board lean, spins and landing correction separate from head orientation. For the next headset pass, compare standing starts, a full boost, a late release and an intentional rail exit. Check control cancellation on pause, controller loss and session exit. Desktop feedback still needs an in-headset equivalent.

## Measurements and current boundaries

- [Physics and gameplay analysis](BFCM-physics-and-gameplay.md) describes the reference build. [Tuning and test cases](BFCM-tuning.json) contains the measured values. Neither file is a list of shipped Tideline features.
- [Motion tests](../tests/motion.test.mjs) run the scalar equations at the reference interval and separately measure the 120 Hz rider's apexes. The runtime has no dependency on the reference files.
- Tideline starts its first stroke at foot contact for responsiveness. Ground travel trades height for speed. Low-speed uphill pushes get extra traction. The park boundary still uses an arcade rebound. [Terrain tests](../tests/terrain.test.mjs) cover both bridge levels, wall sweeps and obstructed rail approaches. Moving surfaces and overhang riding are still outside the model.
- [Line tests](../tests/lines.test.mjs) cover rail geometry, both directions over the spine, steering out of a catch, wall impacts and recovery. Curves use short straight segments. A wallplant requires a deliberate pop and is limited to one per flight. Recovery uses a clear grounded pose or the selected start.
- [Trick tests](../tests/tricks.test.mjs) verify five kickflips for 550, a two-second 50-50 for 308, a combined spine flight, late and truncated tricks, manual timing and recovery. Trick Session awards 150 for a spine transfer and 300 for a wallplant. The new mode keeps chip points separate from the pending line.
- For 3B, use the rail gap to test ordered checkpoints first. The one-minute challenge needs a separate best and an explicit end-of-clock rule for landed but unbanked points. Keep unfinished airborne tricks out of the total.
- Preserve the existing sun chips, 2.6-second chain and 8× cap in the classic modes. Keep old personal bests when introducing new modes.
