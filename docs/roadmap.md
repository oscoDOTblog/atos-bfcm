# Tideline → TO//FLOW feature roadmap

**Next playable goal** · At Rail gap, a player can aim for a rail, feel the catch immediately, carry speed over the gap and choose whether to stay on the line or pop away. Then give that line a reason to play again with a timed route and a one-minute trick challenge.

**Status** · Phases 3A.7–3A.18 are merged. [Original mode](original-mode.md) is 3A.19. Its second park, the Dockyard, adds vert, special surfaces and goals (3A.20–3A.21). Phase 3A.11 has automated and browser results. Player preference and Quest tests remain open. See the [replay lab and comparison](physics-v2.md). The [standalone rail playground](../README.md#rail-playground) now hosts the 3A.12–3A.13 experiment. Hold Phase 3B until the controller is validated.

| Order | What changes for the player | Decision |
| --- | --- | --- |
| 3A.7–3A.8 | Repeat a line and get predictable speed, steering and jump height. | Which differences come from the approach? |
| 3A.9–3A.11 | Pick a rail, feel the catch, transfer or leave on purpose. | Is the new version more responsive while preserving control? |
| 3A.12–3A.16 | Compare the original and continuous approaches on repeatable rails. | Can players catch and leave a line intentionally? |
| 3B.1–3B.3 | Race through gates, chase a score, save a best and retry. | Is there a complete reason to replay Sunset Pier? |
| 3C and 4 | Discover alternate lines, master new tricks, then challenge friends. | Which additions create more choices on a familiar route? |

## 3A.7–3A.11 · Rework how skating feels

### 3A.7 · Record the current ride

**First change** · Add a development-only recorder and replay test for [Rail gap](../README.md#try-continuous-lines). Save the starting pose, course state, input changes by tick and build ID. Replay once straight, once with a 50 ms steering correction and once with a held turn. Add a side pop on the first rail as a fourth case.

- Log the intended rail, predicted target, actual contact, rejection reason, entry and exit speeds, lateral error and release tick. Record the first visible board response and scrape separately from the physics tick.
- Compare the game bundles in the WACZ capture with the [existing analysis](BFCM-physics-and-gameplay.md) and [tuning values](BFCM-tuning.json). Label each finding as observed, inferred or unverified. Where matched play footage is unavailable, leave the comparison open. Keep the archive and its assets out of the runtime.
- Expand the fixtures to include two close parallel rails, an obstructed approach and mirrored directions. Use a clear intended target for each case.

**Done when** the same recording on the same build produces the same target, catch and release ticks twice. Each miss can be traced to approach, selection, contact or presentation. Save the baseline results with the fixtures.

### 3A.8 · Make takeoff predictable

Compare a single push, held push, coast, tuck, braking, sustained carve and tap versus charged jump on flat ground. Repeat the jump over the bridge bank and Twin bowls. Measure speed at takeoff, turn radius, apex, airtime and landing speed. Change one variable at a time in [motion](../src/motion.ts), [rider control](../src/skate.ts) or [terrain](../src/terrain.ts).

**Done when** the [motion](../tests/motion.test.mjs) and [terrain](../tests/terrain.test.mjs) cases pass, tap and charge remain distinct, and the same input clears the same gap at different render rates. Preserve keyboard coasting and touch cruise. If the approach already behaves as intended, keep the existing values and move on.

### 3A.9 · Catch the intended rail

| Player decision | Work in [rails](../src/rails.ts) and [rider control](../src/skate.ts) | Acceptance check |
| --- | --- | --- |
| Choose between two lines | Compare approach direction, projected contact and space to ride out. Track target changes near the crossing. | Mirrored approaches pick the intended side. No last-tick switch to a neighboring rail while the original line remains valid. |
| Make a late correction | Keep direct deck and tip contact available after a prediction misses. Check the full path for obstructions. | Retain all 20 centered catches in the [rail suite](../tests/rail-feel.test.mjs). A wall, buried rail or unreachable height blocks assistance. |
| Stay on or leave | Test a brief tap, held turn before contact, neutral hop and sideways pop separately. | A tap preserves the line. A held turn can miss. A neutral hop can reconnect. A side pop clears the old rail without pulling the rider back. |
| Continue through a change of surface | Check speed and direction at joints, curved coping and moving cable catches. If cable movement causes misses, predict its position at touchdown. | No unexplained speed loss at a flat joint. Both cable spans remain reachable on keyboard and touch. Braking and intentional exits still work. |

### 3A.10 · Make contact easy to see and hear

The rider attaches on contact. The [avatar](../src/main.ts) currently settles over **250 ms on ordinary rails and 500 ms on coping**. That delay is a hypothesis worth testing. It does not establish why a catch feels late.

1. Replay identical physics with the current blend and a shorter experimental blend of **100 ms / 200 ms**. Compare at normal speed and frame by frame. Watch for abrupt sideways jumps and clipping.
2. Align the marker, board pose, sparks and scrape with confirmed contact. A predicted target alone must never trigger a catch sound or a score. Keep the cable cue distinct.
3. Test chase-camera follow separately at a bank, rail exit and landing. Keep the next landing visible. Leave headset orientation and projection under headset control.

**Done when** the first rendered frame after contact shows a clear response, failed catches stay quiet and the presentation change leaves every recorded contact tick, speed and score unchanged. Keep the old blend if the shorter version makes the board jump or clip.

### 3A.11 · Pick the version to ship

Run the same starts on the baseline and candidate. Alternate which build goes first. Record target choice, missed catches, accidental catches, release timing and a short player verdict on responsiveness and control. Compare by input device so touch and keyboard differences stay visible.

| Practice start | Successful line | Intentional alternative |
| --- | --- | --- |
| Roll-on rail | Enter from the low end and hop back on. | Brake before entry or pop sideways. |
| Rail gap | Catch both rails with a brief correction. | Steer past the second rail and recover. |
| Twin bowls and Curved coping | Clear the spine, then test a separate rim entry. | Carve away or brake into a stall and jump out. |
| Cable run and Casper box | Link both spans, then land a separate box slide. | Leave the cable early or miss the box without scoring. |

**Move to 3B** when `npm test` and `npm run build` pass, the deliberate misses still work and the candidate improves the reported problem in paired play. If only the visual change helps, ship that alone. If results are mixed, retain the baseline for that case and document the remaining issue. Track headset readiness separately below.

## 3A.12–3A.16 · Standalone rail playground

| Phase | Status | Playtest |
| --- | --- | --- |
| 3A.12 · Isolated playground | Available at `/playground` in development and production builds. | Try straight, curved, sloped and separated rails. Compare both riders with the same controls. |
| 3A.13 · Continuous guidance | Experimental only. The planner rechecks the airborne path on each simulation tick, favors an existing reachable rail and reduces help when it would oppose steering. Direct deck contact remains available. | Run the 100 ms case, then try steering out, a missed takeoff, a low attraction setting and mirrored start offsets. |
| 3A.14 · Grind transitions | In the playground behind **Flow mechanics**. Rail-to-rail forks and merges, side-pop lane changes, regrinds, downhill gain, low rail-end hops, grind boosts and speed kept through catches. Five layouts, including a 90 m Flow circuit. [Flow lines](../README.md#flow-lines--3a143a15). | Ride line completes five minutes on the circuit with no ground contact and both branches. Then judge by hand whether ten minutes of free skating stays fun. |
| 3A.15 · Jump and camera | In the playground behind **Flow mechanics**. Press-to-jump with release trimming, stronger air steering, softer crooked landings, rail look-ahead, speed FOV and a landing dip. | Compare taps and holds on keyboard and touch. Check that look-ahead never hides the landing and that FOV changes don't cause discomfort. |
| 3A.16 · Movement sandbox | In the playground as **Sandbox**. Quarter pipes, bowl, funbox, platform, pyramid, ledges and rails, plus fall-line steering, reverts and height-field walls behind **Flow mechanics**. [Sandbox](../README.md#sandbox--3a16). | Five minutes of random steering never stalls and reaches the bowl floor and the decks. Then judge by hand: are you still skating ten minutes later? |
| 3A.17 · Game feel | In the playground. Steel and concrete sparks, wheel trails above 9 m/s, synthesized wheel, grind, catch, landing, boost and revert sounds, and a clean-landing pulse. [Game feel](../README.md#game-feel--3a17). | Feedback reads at speed without hiding the landing. Sounds stay pleasant over ten minutes. |
| 3A.18 · Integration | Opt-in on the pier through **Pause → Flow rider** or `?flow`. [Flow rider on the pier](../README.md#flow-rider-on-the-pier--3a18). Classic stays the default, and Flow keeps its own timed best. | Same rail lines with held Ride from every practice start. Twenty seconds of weaving from each start needs no recovery. Still open: hand playtests, touch and Quest frame time, then choose whether Flow becomes the default. |

## 3A.19–3A.21 · Match the reference mechanics

| Phase | Scope | Ready when |
| --- | --- | --- |
| 3A.19 · Original mode | One jump button, automatic tricks, the reference's grind selection, switch, standing tricks and a single combo. [Details and known differences](original-mode.md). | Tests cover the odds, timing and scoring. Still open: hand playtests on keyboard, touch and Quest. |
| 3A.20 · Vert air | Walls past 60°, launches that drop back into the same transition, uphill gravity and lip damping, riding past vertical. | A rider airs a quarter pipe, spins and lands back in it. Grabs, multi-flips and somersaults appear in normal play. |
| 3A.21 · Special surfaces | Wind vents, launch pads with a set landing spot, a powered launch rail and moving conveyors. | Each one behaves the same from every entry speed the rider can reach. |

## 3B · Give the player a reason to retry

Build one complete challenge on the existing park before expanding the mission list. Share start, restart, pause, finish and results handling across both challenges.

| Phase | Player-facing feature | Ready when |
| --- | --- | --- |
| 3B.1 · Pier Sprint | Race from Rail gap through ordered gates with a deadline for each leg. Show the next gate, time left, split and one-action retry. Save the fastest valid finish locally. | Crossing a gate at speed counts once. Skipped, reversed and out-of-order crossings give no credit. A crossing on the deadline counts. Recovery keeps the clock running. Retry resets the whole route. |
| 3B.2 · 60-second Trick Jam | Use Trick Session controls to beat a points target. Show earned points separately from tricks still in flight. | At the buzzer, include completed tricks through the final tick, including landed points waiting to bank. Count each once. Exclude unfinished moves and chips. Test landings one tick before, on and after the buzzer. |
| 3B.3 · Local progression | Show best time, best score and change from the previous best. Award a route medal and unlock a second challenge route. Keep all practice starts available. | Results survive reload when storage works. A failed write leaves the session playable. Slower runs cannot overwrite faster times. Trick Jam and classic 90-second records stay separate. |

**First playable release at 3B.1** · Start Pier Sprint, finish or time out, see the split that cost time, retry immediately and save a faster finish. This is the first end-to-end feature to deliver after the controller pass.

## 3C and 4 · Expand the park in stages

| Priority | Feature | First playable test |
| --- | --- | --- |
| 3C.1 · More routes | Add a named gap, a delivery with a choice of paths and a scavenger hunt using the bridge and underpass. | The high and low routes are distinct. A delivery can finish via either path. A recovered rider cannot collect the same item twice. |
| 3C.2 · More trick choices | Start with switch landings, new grind stances and steep-lip catches from below. Add cancellation, repetition and banking cases for each. | A rider can land switch, link into a different stance and bank the line once. A failed attempt pays nothing for the missed move. |
| 4.1 · Shared challenges | Extend existing presence with private rooms, synchronized starts and challenge results. | Two riders can finish independently and reconnect without duplicating rewards or mixing scores. |
| 4.2 · Presentation | Add board cosmetics, better foot placement, music and pier animation in separate passes. | The board stays readable at contact. Sound cues cut through music. Profile a crowded route before enabling effects on Quest. |

Defer moving platforms, inverted riding, variable gravity and a larger map until a playable route needs them. Revisit a controller rewrite only if repeatable failures span multiple systems and smaller fixes cannot preserve the existing lines.

## XR work alongside each phase

- **3A** · Keep the 120 Hz fixed simulation and engine-independent controller. Compare motion over elapsed time with the 50 Hz reference. On Quest, log frame time, dropped frames and input latency for a standing start, full boost, late pop and side exit. Check pause, controller loss and session exit for stuck inputs.
- **3B** · Add in-headset next-gate direction, time, score and retry. Verify that both challenges can be started, completed and retried without a desktop menu. Keep board lean, spins and landing correction independent of head movement.
- **Before calling XR ready** · Record headset model, refresh rate, performance and comfort observations. Desktop results alone leave headset readiness open.

## Existing features to protect

Phase 1 shipped in [PR #1](https://github.com/oscoDOTblog/atos-bfcm/pull/1). Phase 2A shipped in [PR #2](https://github.com/oscoDOTblog/atos-bfcm/pull/2). Phase 2B shipped in [PR #3](https://github.com/oscoDOTblog/atos-bfcm/pull/3). Phase 2C shipped in [PR #4](https://github.com/oscoDOTblog/atos-bfcm/pull/4) and Phase 3A in [PR #5](https://github.com/oscoDOTblog/atos-bfcm/pull/5). Phase 3A.5 covers rail feel and controls. Phase 3A.6 adds playable lines for testing transfers and scoring.

| Phase | Scope | Regression check |
| --- | --- | --- |
| 1 · Sunset Pier | Merged. IWSDK park, keyboard and touch, free skate, 90-second attack, optional presence and experimental WebXR. | Keep the opening boost, three-chip route, two-way rail approach and mode switching playable. |
| 2A · Rider control | Merged. Timed kicks, drag, braking, tuck speed, carving, charged pops, short landing buffer and edge grace. Straight rails get a first pass at approach prediction, drag and exits. | Tests reproduce isolated speed and jump references. Players can distinguish a tap from a full charge, follow the center line and leave a slide without immediately snapping back. |
| 2B · Terrain and landings | Merged. Static triangle meshes over the pier height field, a bridge and underpass, capsule sweeps, weighted contact probes, slope momentum, pumping, crest release, touchdown alignment and compression. | A slow rider follows a crest and a fast rider clears it. A bank-to-flat landing preserves plausible speed. A bridge can be ridden over and passed under. No clipping on a high-speed approach. |
| 2C · Continuous lines | PR #4. Connected and sloped rails, curved coping, late approach checks, rail gaps, twin bowls, wallplants, spine transfers and recovery. [Practice starts](../README.md#try-continuous-lines) make the lines repeatable. | A rider can carve a bowl, transfer to another rail or deliberately miss it. An obstruction or short runout prevents a forced catch. A missed line has a playable recovery. |
| 3A · Trick decisions and scoring | Merged. [Trick Session](../README.md#trick-session) adds player-controlled flips, late flips, grabs, spins, manuals, three rail families, held scoring, repeat penalties and combo banking. | Short flights truncate tricks cleanly. Five identical kickflips earn 550 under the new rules. The current 90-second leaderboard stays separate. |
| 3A.5 · Rail feel and control | [Mechanics audit](rail-feel.md). Close slow and angled misses, add physical catches, low roll-ons, neutral regrinds, touch cruise and the missing flip and grab choices. | All 20 centered approaches catch. A steering tap preserves the line. A sustained turn misses, a sideways pop exits and a wall blocks the catch. Compare both practice lines by hand. |
| 3A.6 · Advanced lines | [Cable run, coping exits and Casper box](rail-feel.md#phase-3a6--advanced-lines). Add automatic ramp launch, two swaying spans, tip-ins, brake stalls and three box stances. | One push on touch or held W links both cables. Inward steering rolls into the bowl. A missed box landing pays nothing. Brake, jump or ride off the end to exit a slide. |

## Measurements and current boundaries

- [Physics and gameplay analysis](BFCM-physics-and-gameplay.md) describes the reference build. [Tuning and test cases](BFCM-tuning.json) contains the measured values. Neither file is a list of shipped Tideline features.
- [Motion tests](../tests/motion.test.mjs) run the scalar equations at the reference interval and separately measure the 120 Hz rider's apexes. The runtime has no dependency on the reference files.
- Tideline starts its first stroke at foot contact for responsiveness. Ground travel trades height for speed. Low-speed uphill pushes get extra traction. The park boundary still uses an arcade rebound. [Terrain tests](../tests/terrain.test.mjs) cover both bridge levels, wall sweeps and obstructed rail approaches. Moving ground platforms and overhang riding are still outside the model. Each run simulates its own moving cables.
- [Line tests](../tests/lines.test.mjs) cover rail geometry, both directions over the spine, steering out of a catch, wall impacts and recovery. Curves use short straight segments. A wallplant requires a deliberate pop and is limited to one per flight. Recovery uses a clear grounded pose or the selected start.
- [Trick tests](../tests/tricks.test.mjs) verify five kickflips for 550, a two-second 50-50 for 308, a combined spine flight, late and truncated tricks, manual timing and recovery. Trick Session awards 150 for a spine transfer and 300 for a wallplant. It keeps chip points separate from the pending line.
- Preserve the existing sun chips, 2.6-second chain and 8× cap in the classic modes. Keep old personal bests when introducing new modes.
