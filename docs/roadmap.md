# Tideline → TO//FLOW roadmap

Phase 1 shipped in [PR #1](https://github.com/oscoDOTblog/atos-bfcm/pull/1). Phase 2A shipped in [PR #2](https://github.com/oscoDOTblog/atos-bfcm/pull/2). Phase 2B adds the first stacked route. Phase 2C can now build rail transfers on the same terrain queries.

| Phase | Scope | Ready when |
| --- | --- | --- |
| 1 · Sunset Pier | Merged. IWSDK park, keyboard and touch, free skate, 90-second attack, optional presence and experimental WebXR. | Keep the opening boost, three-chip route, two-way rail approach and mode switching playable. |
| 2A · Rider control | Merged. Timed kicks, drag, braking, tuck speed, carving, charged pops, short landing buffer and edge grace. Straight rails get a first pass at approach prediction, drag and exits. | Tests reproduce isolated speed and jump references. Players can distinguish a tap from a full charge, follow the center line and leave a slide without immediately snapping back. |
| 2B · Terrain and landings | This change. Static triangle meshes over the pier height field, a bridge and underpass, capsule sweeps, weighted contact probes, slope momentum, pumping, crest release, touchdown alignment and compression. | A slow rider follows a crest and a fast rider clears it. A bank-to-flat landing preserves plausible speed. A bridge can be ridden over and passed under. No clipping on a high-speed approach. |
| 2C · Continuous lines | Next. Replace straight rail assumptions with connected segments, slopes, curved coping and transfers. Predict a reachable landing and lock the approach late. Add bowls, wallplants, spine transfers and safe recovery. | A rider can carve a bowl, transfer to another rail or deliberately miss it. An obstruction or short runout prevents a forced catch. A missed line has a playable recovery. |
| 3A · Trick decisions and scoring | Use confirmed air and rail times for late flips, grabs, spins, manuals and grind families. Add held scoring, repeat penalties and combo banking as a separate ruleset. | Short flights truncate tricks cleanly. Five identical kickflips earn 550 under the new rules. The current 90-second leaderboard stays separate. |
| 3B · Objectives and progression | Build a short timed route and a one-minute points challenge first. Follow with gaps, delivery routes, scavenger hunts, unlocks and local bests. | Checkpoint order and individual deadlines work. A score earned just before time expires counts before banking. A completed run survives reload. |
| 4 · Social and presentation | Private rooms, shared challenges, customization, music, environmental animation and rider IK. | Two clients can join, ride, see trick poses, finish a challenge and reconnect without mixing up scores. |

## What carries over to XR

Keep the 120 Hz fixed step and engine-independent motion code. The 50 Hz reference is useful for checking the equations. Changing the host clock would also affect every existing timer and pose update. Feed real elapsed time into the accumulator and measure simulation cost, dropped frames and latency on Quest as each phase lands.

Keep board lean, spins and landing correction separate from head orientation. For the next headset pass, compare standing starts, a full boost, a late release and an intentional rail exit. Check control cancellation on pause, controller loss and session exit. Desktop feedback still needs an in-headset equivalent.

## Measurements and current boundaries

- [Physics and gameplay analysis](BFCM-physics-and-gameplay.md) describes the reference build. [Tuning and test cases](BFCM-tuning.json) contains the measured values. Neither file is a list of shipped Tideline features.
- [Motion tests](../tests/motion.test.mjs) run the scalar equations at the reference interval and separately measure the 120 Hz rider's apexes. The runtime has no dependency on the reference files.
- Tideline starts its first stroke at foot contact for responsiveness. Ground travel trades height for speed. Low-speed uphill pushes get extra traction. The park boundary still uses an arcade rebound. [Terrain tests](../tests/terrain.test.mjs) cover both bridge levels, wall sweeps and obstructed rail approaches. Moving surfaces, overhang riding and connected rails are still outside the model.
- Preserve the existing sun chips, 2.6-second chain and 8× cap while tuning movement. Compare a recorded run through the same park before changing scoring. Keep old personal bests when introducing new modes.
