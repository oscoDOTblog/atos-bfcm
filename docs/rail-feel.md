# Phase 3A.5 · Rail feel and mechanics audit

The most frequent miss on Sunset Pier came from requiring a successful prediction before the board could catch a rail. The old search rejected slow or diagonal approaches, and a single hard steering sample could discard a valid line or dismount a rider. The new controller checks actual board contact as well as the forecast. Hold a turn to miss a line, or pop sideways to leave one.

The numbers below describe the 3A.5–3A.6 baseline. See [3A.7–3A.11 results](physics-v2.md) for current catch timing, cable forecasts and steering changes.

## Reproduce the difference

Run `node --test tests/rail-feel.test.mjs` with Node 22.18 or later after `npm ci`. The [test fixtures](../tests/rail-feel.test.mjs) use the same 120 Hz Rider and Run as the game. The baseline is [main after PR #5](https://github.com/oscoDOTblog/atos-bfcm/commit/2ffe65907b277491fd6b7599a3a7ce99f7c72c4b). Both columns measure **Tideline**. The Shopify build supplied the behavioral targets. These are controlled examples, so the counts cannot predict a player's overall catch rate.

On flat ground, approach a straight 0.75 m rail at 0°, 20°, 35°, 38° and 45°. Set the starting offset to cross the centerline about 0.34 seconds after a tap pop. Observe the first 100 ticks.

| Approach speed | Baseline catches | Revised catches |
| --- | ---: | ---: |
| 2.9 m/s | 0/5 | 5/5 |
| 3.1 m/s | 1/5 | 5/5 |
| 8 m/s | 3/5 | 5/5 |
| 12 m/s | 3/5 | 5/5 |
| Total | 7/20 | 20/20 |

For a second check, start Trick Session at **Rail gap** and hold Ride. The straight run catches at tick 261. Count the ticks attached through tick 319, starting the simulation at tick zero.

| Full steering input, first tick included and last excluded | Baseline ticks on rail | Revised ticks on rail |
| --- | ---: | ---: |
| None | 59 | 59 |
| One tick just before contact, 259–260 | 0 | 59 |
| 50 ms before contact, 255–261 | 0 | 59 |
| Sustained turn, 239–261 | 0 | 0 |
| Two ticks after contact, 262–264 | 1 | 59 |
| 50 ms after contact, 270–276 | 9 | 59 |

## Which mechanics changed

The [reference notes](BFCM-physics-and-gameplay.md) identify the measured build and [tuning data](BFCM-tuning.json). The implementation below adapts those observations to the pier. The 100 ms steering threshold, practice rail, controls and feedback are Tideline design choices.

| Area | Change and limits |
| --- | --- |
| Finding a rail | Check crossing time against each segment's slope for up to 2.5 s at speeds from 1 m/s. Use a projected 0.8 m deck, 1 m effective offset and 5 m/s correction budget. Rank close lines first. Ignore 5 mm of error. Preserve travel along the rail during lateral correction. |
| Height and obstacles | A pop can gain enough lift to clear a reachable raised line by 0.30 m. Recheck within 0.25 s of contact. Never add lift mid-flight. Check the corrected arc, the short snap and 1.5 m of runout across joints. |
| Physical contact | A descending board can catch without a planned line. Test the rotated deck, including tip contact. Accept up to 0.10 m above in flight, 0.40 m at ground impact and 0.25 m below. Require clear terrain and reject obstructions. |
| Near misses on landing | For 0.30 s after landing, check within 0.30 m of a rail standing at least 0.15 m above ground probes 0.40 m to either side. A deliberate miss suppresses this recovery. |
| Ground entries | A low rail or tagged bowl rim can catch without popping. Require 4.5 m/s, alignment within 35° and a metre of clear path. Braking or charging blocks the automatic entry. The raised approach at Rail gap still uses its assisted hop. |
| Control and exits | Steering beyond 60% for 0.10 s opts out in flight. Turning alone keeps the rider on a rail. Pop with over 30% steering to add 3 m/s sideways and ignore the old rail. A neutral hop can reconnect after 0.25 s. |
| Speed | Blend projected and horizontal speed on entry and credit excess descent. A same-line hop can add speed up to 12 m/s. Project 9.81 m/s² along the rail. Grinds lose 0.25 m/s² and slides 1.2 m/s². Slow uphill riders can reverse. A flat stall releases after the initial 0.20 s. |
| Stance and feedback | The last quarter second accepts a stance request. Actual contact starts scoring. Deck angle and lateral offset select a default stance in Trick Session. A marker shows the target. The avatar settles over 0.25 s or 0.50 s on coping. Sparks and a speed-sensitive scrape signal contact. |
| Flight and landing | Steer to spin at up to 420°/s with response rates of 10/s or 30/s off a rail. The dedicated Spin action responds immediately. Resolve the error relative to a forward or switch landing, scrub speed, align over 0.12 s and rebuild grip over 0.30 s. Carry a buffered jump through touchdown only if requested in the last 0.10 s. |
| Ground speed and input | Boost pads require forward travel within 45° and accelerate the forward component. Tuck gain is suppressed by pushing and manuals. Touch Ride starts cruise toward 12 m/s. Releasing Brake retains the slower pace or cancels cruise below 1.5 m/s. Keyboard coasting is independent. |
| Trick selection | All six flip and ten grab base scores are covered by [tests against the tuning table](../tests/tricks.test.mjs). Double-press and hold for a manual or nose manual. A new Jump press after 0.25 s can request a late flip with enough air left. See the [control chart](../README.md#trick-session). |

## Phase 3A.6 · Advanced lines

Use **Pause → New trick session**, then open Pause again and choose the practice start. [Advanced line tests](../tests/advanced-lines.test.mjs) exercise these behaviors at 120 Hz. The clock, camera and original chip routes are unchanged.

| Start | Player interaction | Measured behavior and Tideline choices |
| --- | --- | --- |
| Cable run | Roll up the turquoise drive rail, then let the two striped spans carry you. Hold Jump while on the drive rail to charge the automatic launch. A side pop kicks the cable the opposite way. | Forward drive starts 1.4 m along the rail and accelerates at 10 m/s² toward 13 m/s. Those settings and the two 13 m spans are authored for this course. Each cable moves toward 12 m/s at up to 20 m/s². Braking overrides the drive. Releasing a charge already used by the launch cannot send another jump. |
| Cable run | Watch the board follow the cable and listen for a higher note on the second catch. | The span has fixed anchors, parabolic sag and a damped lateral oscillator with a 1 s period, 0.05 damping ratio and 0.64 m maximum offset. The ride and render paths share 16 segments. The 1.5× multiplier applies to both start and held points before normal repeat penalties. Ground contact or recovery clears the link. |
| Curved coping | Steer toward the bowl for 120 ms after catching. Brake down to 2.5 m/s or slower for a brief hang. Jump to interrupt it. | Sample both sides for the downhill face, reject a blocked transfer and roll onto the slope. The stall tips through 10° before rolling in. Held points stop while stationary. The 120 ms threshold and brake trigger adapt the reference to the shallower pier bowls. A neutral coping pop adds 2.4 m/s inward. |
| Casper box | Jump from flat ground onto the marked top. Manual selects Nose Casper and Grab selects Primo. Steer to spin. | The takeoff forecast and actual landing must both reach the top. The slide suppresses push and tuck, adds 2 m/s² drag and caps spin at 720°/s. Direction changes start a fresh rotation count. Each credited half-turn adds 100 points to the same trick. Exit with a pop, Enter, braking, speed at or below 1.5 m/s or the end of the box. |

The practice route links two distinct spans with no steering, jump or trick input. In the scripted Trick Session with held W, the launch occurs at tick 268, cable catches at 337 and 476, and ground contact at 641. A single touch Ride press gives ticks 257, 326, 465 and 630. These are measurements of this course, with the first tick numbered zero.

## Remaining gaps and order of work

| Priority | Difference | Next useful check |
| --- | --- | --- |
| Before signing off on feel | No matched input recording from the reference build. Board spin prediction extrapolates the current rate. The steering cutoff, slide choices, camera and scrape are subjective. | Compare the same approaches from both directions, including near-parallel lines, deliberate misses and early exits. Log first contact, offset, speed and release time. |
| Advanced lines | The pier has tagged coping and a brake-triggered hang. The reference also detects a slow board catching a steep lip from below. Cable sway is local to each run and predictions use the current curve. | Test steep approaches from below and forecast where a moving cable will be when the rider lands. |
| Terrain and recovery | Tideline uses a 120 Hz simulation, static mesh sweeps, a height field and a bounded park. The reference steps at 50 Hz and includes moving support, overhangs, special launch curves, environment gravity and more transition handling. | Compare slope exits, inverted travel and moving platforms separately from basic rail tuning. |
| Trick rules | Player-selected moves and procedural poses differ from random selection and authored animations. Box stances use player choices. Standing off the board, automatic somersaults, advanced grind variations and full switch behavior remain open. Classic modes keep their arcade scoring. | Add state-specific tests for entry, cancellation, repetition and banking before changing score rules. |
| Phase 3B | The 90-second run and sun chips do not cover ordered gates with individual deadlines, earned-score challenges, deliveries, collections or persistent rewards. Cable links are detected locally. | Start with an ordered route and a 60-second challenge that counts completed tricks before banking. |
| Phase 4 and XR | Shared presence is limited. The desktop field of view and boost effect leave headset orientation and projection alone. Quest latency, comfort, audio and frame rate remain unmeasured. | Profile crowded lines on device, verify controller release and decide which cues belong in the headset. |
