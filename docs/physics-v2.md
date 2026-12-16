# Skating pass · 3A.7–3A.11

**Status** · Controller and feedback changes are ready for playtesting. The automated comparison is complete. Player preference and Quest measurements are open.

## Try the difference

Run `npm ci` and `npm run dev` with Node 22.18 or later. Add `?lab` to the local URL, for example `http://localhost:5173/?lab`. The lab loads only in development.

1. Choose **S-turn**. The rider makes two opposite 50 ms corrections just before the first catch. Look for a turquoise target, a brief gold ring when the board connects and a second catch across the gap. **Rail gap** runs the same approach straight.
2. Toggle **Fast blend** to **Old blend**, then **Replay**. Compare board alignment at the first catch. Restore the fast setting, toggle **New camera** to **Old camera** and replay to compare the bend and landing independently. The labels show the active setting. Both presets run the current controller.
3. For your own line, choose a practice start from Pause. **Record** resets that start and captures up to two minutes. **Stop** freezes the ride. **Replay** resets the same course and repeats the inputs. **Save JSON** stops and exports the current trace. R returns to live play. Save before restarting, pausing, recovering or leaving the tab.

The trace stores the Git build identifier at Vite startup, start pose, mode, control changes and zero-based simulation ticks. Every recording starts with fresh cables, score and collectibles. The presets also declare the intended rail indices. Manual rides record observed targets only. Each catch records horizontal offset in metres and entry speed in m/s. A lost target records a steering opt-out, wallplant or invalid path. An unassisted landing can simply mean there was no target. Frame and scrape events mark the host's first visual and audio updates after a catch. They cannot measure display or speaker latency.

Use `node --test tests/physics-v2.test.mjs` for the scripted cases. To replay an exported file in Node from the repo root, run the following with the JSON file in that directory.

```sh
node --input-type=module -e "
  import { readFileSync } from 'node:fs'
  import { replay } from './src/replay.ts'
  const { tape } = JSON.parse(readFileSync('tideline-ride.json', 'utf8'))
  const { trace } = replay(tape, 60, 'local')
  console.table(trace.events)
"
```

## What changed

| Measurement | [Before](https://github.com/oscoDOTblog/atos-bfcm/commit/705dee2fc55dd79a5be6b9e44be64c28f07be8df) | Candidate |
| --- | --- | --- |
| Opposite corrections on ticks 247–258 | Target lost at 258, missed both rails | Caught at 261 and 382 |
| Straight Rail gap, keyboard | Caught at 261 and 382 | Same ticks and entry speeds of 9.35 and 9.58 m/s |
| Held turn on ticks 239–260 | Missed | Missed |
| Side pop on tick 292 | Left rail, no recatch | Same |
| Aligned rail chosen at crossings | 0 of 12 | 12 of 12 |
| Maximum lateral snap on a moving cable in six trials | 35 cm | 12 cm |
| Ground reversal after a half-second turn at an initial 8 m/s | 8 more ticks turning the old way | Heading changes on first opposite tick |
| Visual settle time, regular / coping | 250 / 500 ms | 100 / 200 ms |

These are controlled Tideline cases. The crossing test puts a parallel target 6 cm off center beside a crossing line at 0.3, 0.8 or 1.2 radians, mirrored and with both array orders. The planner and independent deck probe both prefer the aligned line. The ranking adds the lateral drift expected over the next 25 cm of travel. Existing distance, height, wall and runout limits still apply. Six separate cable approaches use initial lateral velocities of ±2, ±3 and ±4 m/s. The late correction projects a copy of the moving span to predicted touchdown. The rider still catches the live cable.

The controller counts hard steering in one direction for 100 ms before declining a catch. A reversal restarts that clock. On the ground a strong reversal clears residual lean. The chase camera follows rail bends and flight more quickly, softens sudden changes in the aim point and resets after recovery. Headset orientation remains player-controlled. Losing the controller while charging cancels the request.

## Movement checks

The unchanged flat-ground controls gave these speeds after one second. From rest a single tap reached 2.52 m/s and a held push reached 6.15 m/s. From 12 m/s coasting reached 11.58 m/s, tucking reached 14.00 m/s and braking stopped the rider. A sustained turn changed heading by 1.27 radians over that second.

| Start and release tick | Takeoff speed (m/s) | Rise (m) | Flight (s) | Landing speed (m/s) |
| --- | --- | --- | --- | --- |
| Flat, 60 | 7.79 / 9.29 | 0.80 / 1.27 | 0.550 / 0.692 | 7.79 / 9.29 |
| Bridge ramp, 205 | 9.25 / 5.85 | 1.11 / 1.51 | 0.525 / 0.583 | 9.25 / 5.35 |
| Twin bowls, 149 | 11.01 / 10.95 | 0.37 / 0.89 | 0.050 / 0.100 | 13.15 / 13.23 |

Each pair is tap / 60-tick charge. Flat starts at 8 m/s and coasts. The course starts hold Ride. The uphill bowl catches a premature pop almost immediately. Ride through the lip to transfer automatically. These measurements matched between builds, so push, drag, slope and jump constants stay unchanged.

## Evidence and remaining checks

- **Observed in the capture** · The supplied WACZ contains World-CJfuMeBG.js. The [previous tuning sheet](BFCM-tuning.json) names World-DnzF3G8R. The captured bundle checks for at least 1 m/s in rail selection, checks 4.5 m/s for rolling on and uses distinct grind and slide friction values of 0.25 and 1.2. It also accounts for vertical speed from a fall. These checks support retaining those parts of the controller. No archived script or asset ships with the game.
- **Measured in Tideline** · Scripted keyboard and touch inputs at seven practice starts produced matching before/after positions, speeds and scores after 660 ticks. Replays of the five Rail gap cases preserve physics events at simulated 30, 60, 90 and 144 Hz. Chromium exercised the lab and the ordinary UI. The desktop physics step remains 120 Hz.
- **Still to judge** · Faster visual settling may reduce the perception of lag. There is no matched input recording from the reference game. Compare both camera and blend settings in alternating order on Roll-on rail, Rail gap, Twin bowls, Curved coping, Cable run and Casper box. Check for wrong catches, clipping, readable landings and unwanted exits. Record preference separately for keyboard and touch.
- **Quest** · Test trigger release, controller loss and session exit, then measure frame time, dropped frames, input latency and comfort on a standing start, boost, late pop and side exit. Browser automation does not verify headset comfort.
