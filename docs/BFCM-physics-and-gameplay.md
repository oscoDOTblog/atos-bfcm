# BFCM 2026 skating physics and gameplay

**Engineering notes for TO//FLOW · December 14, 2026**

The skater runs on a custom controller. It predicts where the board will land, adjusts some trajectories, aligns the board, and chooses tricks that fit the available airtime. These decisions explain how a small number of inputs can produce a wide range of moves. The best first test for a port is a flat approach, a bank, a short gap, and a rail with a clear exit.

## Evidence and limits

The uploaded ZIP has 13 entries, including directories. It contains the boot code, scoring logic and dependency list. The matching game modules loaded on demand were absent. I retrieved the exact filenames listed in the archive from Shopify's public CDN. The world module imports the same application build as the ZIP.

I traced the shipped JavaScript and ran selected gravity, pop, drag, crouch, turn and score routines in isolation with controlled inputs. The jump heights and flight times below are continuous ballistic calculations. I did not replay the full level, compare frame captures, test in a headset or audit server behavior. Thresholds are from this build. Geometry, moving objects, special launches and input timing can change the actual outcome.

## 1. Simulation and contact

| System | Recovered behavior |
|---|---|
| Update | Fixed 0.020 s steps, interpolated presentation. The controller computes movement, resolves the capsule, then supplies a kinematic transform to Rapier. |
| Body | Pose height 1.70 m. Collision capsule height 1.55 m, radius 0.22 m, local center 0.075 m above the pose center. |
| Collision | Split travel into at least one step, using the ceiling of planned distance divided by 0.08 m. Resolve overlap at the start and after each move. At 12 m/s this gives three substeps per tick. |
| Ground | Probe from 0.35 m above the feet along the board's up axis, looking back down for 0.65 m. The center hit is required and counts twice. Four corner probes at ±0.12 m sideways and ±0.25 m lengthwise each contribute one normal. Normalize the sum. |
| Gravity | World Y is −30 m/s². The skater uses −13.734 before slope projection, −21.582 during normal flight, and −9.81 projected onto a rail. Atlantis halves the rider gravity scale. Targeted launches can override air gravity. |

**Riding.** Test coping and rail entries, probe the ground and decide whether to leave it. A missing probe or a gap over 0.15 m breaks normal contact. Near a crest, the controller estimates how quickly the normal changes with distance. It subtracts speed squared times that curvature from support acceleration and can check three points along a short projected flight. A fast rider can clear a crest that a slow rider follows.

The controller smooths the surface normal twice, rotates velocity onto the new plane and applies slope gravity. It also accounts for moving surfaces. Steering and grip precede drag, pushing, pads, pumping and crouch gain. Snapping the feet vertically changes speed according to the height gained or lost. For a snap of height Δy the new speed squared is max(0, speed² − 2 × 13.734 × Δy) under normal gravity.

**Airborne.** Apply flight gravity and any chosen curve, process walls and spin, update the landing forecast, align the board and test contact. The controller can select a better path around bowl lips or into a transition. The same forecast guides trick timing and the follow camera.

**Grinding.** Track a path segment, distance along it, travel sign, facing and trick family. Advance along connected segments and handle reversal, stalls, hops, coping exits and release back to flight.

## 2. What the controls actually do

| Input | Result |
|---|---|
| W / ↑ | Push. Holding repeats strokes. A fresh queued press can produce a stronger stroke. |
| S / ↓ | Brake. A sustained stop can transition to standing off the board. |
| A / D or ← / → | Steer on the ground, spin in flight and influence the direction of a rail exit. |
| Space | Hold to crouch and charge. Release to request a pop while riding. A new press more than 0.25 s into flight can request a late flip. Standing tricks have separate handling. |
| Double-press and hold forward or back | Request a manual or nose manual. The second press must arrive within 0.175 s. A preceding rapid pair can suppress another double press. |
| Backspace / Enter | Return to an available marker / request an exit while in a Casper slide. |

Gamepad steering has a 0.12 dead zone. Touch mode includes automatic cruising toward 12 m/s, with braking and a lower restart target. This changes coast behavior. The numerical tests below use desktop-style input with cruise disabled.

### Speed and turning

- **Pushing** follows the animation. A typical rolling stroke lasts 0.575 s and starts delivering speed around 0.283 s. Its base gain is 3.3 m/s, or 2.3 below 0.5 m/s, plus compensation for rolling drag. A queued press multiplies the base gain by 1.3. Held strokes target 12 m/s and queued strokes target 15 m/s. Held intervals stretch from 0.6 to 4 s as speed rises from 8.4 to 12 m/s. Uphill effort can shorten the interval.
- **Coasting** normally loses 0.42 m/s², plus 0.5 times speed above 12 m/s. Add 0.3 × clamp(4 − speed, 0, 1) at low speeds and another 12 while braking. Above the usual 22 m/s soft limit, a further 20 m/s² trims excess speed. Special ramp carry can raise the limit.
- **Crouching** reduces the above-12 drag coefficient to 65% at full crouch. After 0.25 s it also adds up to 6 m/s², tapering over the last quarter of the 15.5 m/s target. Requires at least 0.5 m/s and a slope of at most 60°. Braking, pushing, manuals and Casper slides block the gain. Body crouch blends in over 0.30 s and out over 0.15 s.
- **Pumping** rewards descending through concave transitions. Gain depends on curvature, speed and recent input. It fades between 7.5 and 11.25 m/s and disappears at half smoothed steering or above.
- **Boost pads** check approach direction within 45° and speed above 0.3 m/s. They add up to 60 m/s² along the boost direction toward 20 m/s. Carry suppresses excess drag, with a 1 s hold and 1.5 s fade during ordinary riding off the pad.

For steering, shape the signed input with an exponent of 1.5. Smooth toward it by a fraction of 1 − exp(−10 × dt) per step. Let v be the larger of 3 and current speed. The basic yaw rate in radians per second is

`smoothedInput × abs(shapedInput) × v × min(1 / 1.4, 13 / v²)`

A sustained carve can increase this by up to 1.5× over one second. Full crouch adds another 1.25×. With full steering already established and both multipliers at 1, the isolated routine yields 93.11°/s at 8 m/s, 62.07°/s at 12 m/s and 33.86°/s at 22 m/s.

## 3. Jumps, airtime and recovery

Charge is held seconds divided by 0.5, clamped to [0, 1]. For a level launch at normal gravity and the default height scale, the vertical impulse is

`sqrt(2 × 21.582 × 0.8) × (1 + charge × bonus)`

The bonus is 0.26 normally or 0.35 while grinding and for less than 0.5 s afterward. On steeper faces the controller blends the surface normal and world up. A kicker can apply the pop straight up.

| Case | Tested launch speed | Ideal rise | Ideal time back to launch height |
|---|---:|---:|---:|
| Uncharged | 5.876 m/s | 0.800 m | 0.545 s |
| 0.25 s hold | 6.640 m/s | 1.022 m | 0.615 s |
| 0.50 s hold | 7.404 m/s | 1.270 m | 0.686 s |
| Full rail pop | 7.933 m/s | 1.458 m | 0.735 s |

A rider who rolls off an edge can still pop for 0.25 s. A queued request lives for 0.30 s, but touchdown discards one older than about 0.10 s. A dip can briefly defer a pop. These are separate timing rules.

- **Spin** targets up to 420°/s with exponential response rates of 10/s normally and 30/s coming off a rail. Rotation of the board is separate from the velocity path.
- **Landing** uses swept segments every 0.04 s, normally looking up to 3 s ahead with a 0.10 m sweep radius. Alignment can start 0.60 s before contact, aiming to finish 0.06 s early with tilt limited to 360°/s. The board can align forward or backward. For typical landings more than 3° out of line, it applies a 0.12 s correction and a speed loss proportional to squared sine of the error. Grip normally rebuilds over 0.30 s.
- **Wallplants** check eligible air states, approach direction, surface angle, height and nearby geometry. They reflect horizontal velocity, retain 80% of it and clamp downward velocity to zero at the response. The stick timer is 0.15 s and a similar wall normal has a 0.50 s cooldown.
- **Recovery** tracks a safe pose. Outside supported states, remaining within 0.15 m for roughly 0.75 s can trigger recovery. If restoration fails, a search samples twelve directions for a clear way out.

## 4. Why rails feel forgiving

1. At takeoff, forecast the crossing, board orientation and landing point. Check whether another surface would be hit first. The standard assisted candidate search requires roughly 1.5 m of usable line after contact, at most 1 m effective board offset and at most 5 m/s of required correction. Special crossings and hops can change the offset test.
2. For the chosen line, divide the signed lateral miss by the time left, reverse its sign, and clamp the correction to ±5 m/s. Add that change perpendicular to the rail, preserving along-rail speed. Ignore misses at or below 0.005 m. Recompute and refine up to twice. For example, a 0.40 m miss with 0.25 s left calls for a 1.6 m/s sideways correction. When a valid plan is within about 0.25 s of contact, commit the trick family and guide board rotation. A separate unassisted proximity check uses 0.6 m. A single global snap radius would miss this behavior.
3. At entry, blend absolute along-rail speed halfway toward horizontal speed when that is higher. Falling onto the line or hopping back onto it can add speed. Direction follows the sign of the velocity projected onto the rail.
4. Apply gravity along the tangent. Ordinary straight grinds lose 0.25 m/s² and slides lose 1.2 m/s². Coping and powered lines have special cases. A near-stalled uphill rider can reverse. A slow rider on a flatter segment can drop off.
5. A jump with more than 0.3 lateral input can add 3 m/s sideways and ignore the old rail until landing. Coping and launch ramps have exceptions. A normal grind hop applies a 0.25 s lockout. A neutral hop can reconnect to the same rail and gain speed toward 12 m/s.

## 5. Tricks and scoring

The normal jump input randomly chooses among six flip candidates. Predicted flight time controls whether the chosen flip plays, speeds up or is removed. In the short-air path a forecast below 0.45 s cancels the flip. An eligible late flip needs about 0.30 s remaining when known. A rail approach can reject a flip requiring more than 1.75× playback. Long ramp flights can add automatic grabs or somersaults.

| Action | Start or one-time points | Additional points per second |
|---|---:|---:|
| Ollie | 50 | — |
| Kickflip / 360 shuv-it / hardflip / varial kickflip / impossible / 360 flip | 200 / 250 / 300 / 300 / 350 / 400 | — |
| Grab / wallplant / somersault | 200–300 / 300 / 750 | — |
| Grind | 100 | 104 |
| Slide or Casper | 150 | 125 |
| Darkslide | 300 | 187.5 |
| Manual | 50 | 62.5 |

- Spin credit uses floor((absolute degrees + 35) / 180). The first four half-turn counts award 150, 400, 750 and 1,200. Beyond that, use 400 × half-turn count. Vert air requires at least two half-turns. Normal spin credit is finalized on a riding landing outside Casper.
- Late flips and rope grinds each have a 1.5× bonus in their applicable paths. Casper rotations add 100 per credited half-turn before repeat penalties.
- Each matching trick part already in the combo reduces the next award by 25 percentage points down to 25%. A held entry keeps its initial factor. There is no general combo-length multiplier in the inspected scorer.
- A manual becomes active after 0.20 s of eligible sustained tilt. The score starts after another 0.72 s of active manual time. A manual can bridge the combo before it starts awarding points.
- Bank the rounded sum after 3.36 s of eligible idle riding. Airtime, grinding, active manuals, Casper and held entries interrupt the timer. Changing the presentation generation on a reset can drop the pending combo. A separate earned counter tracks points as they accrue.

## 6. Activities and progression

The beach trial has 13 ordered checkpoints with 2.25 m radii and individual 12–16 s deadlines. Reaching a checkpoint resets the next leg's timer. Most intermediate gates grant a 5 m/s kick. The best result minimizes total time.

The food-truck challenge asks for 10,000 points in 60 s. It uses the change in earned points, so a trick can count before the combo banks. After meeting the target, a rematch requires beating the personal best.

The quest list also covers letter, power-icon and bag collections, a delivery, and visits to outfit and board customization. Rewards include decks, a top and a trail. Challenge watchers detect events such as linked rope grinds, a long coping grind, a waterfall double backflip and a soccer goal. The nose-manual-to-grind challenge is filtered out on touch devices. Local storage keeps quest progress, completed challenges, best results and outfit state.

## 7. Test plan for TO//FLOW

These are proposed implementation priorities. The supplied archive contains no TO//FLOW code.

1. Build a fixed-step rider with a separate render pose. Test flat-ground stroke timing and speed-dependent yaw before adding tricks. At 12 m/s, one 20 ms step of isolated coasting should yield 11.9916 m/s, braking 11.7516 and fully engaged crouch 12.10025. After 500 full crouch steps from 12, friction and crouch gain alone settle at 14.69001 m/s.
2. Add a bank and a crest. Compare slow contact with fast takeoff. Check that a release 0.20 s after rolling off works and one at 0.30 s no longer uses edge grace.
3. Add a straight rail and a second rail behind an obstacle. Draw the raw trajectory and assisted landing point. Verify that an obstructed target is rejected and a deliberate side exit clears the original rail.
4. Feed the same prediction to tricks and scoring. Five kickflips in one combo should award 200 + 150 + 100 + 50 + 50 = 550. A fresh grind plus exactly two seconds of scored hold adds 308. Both cases passed isolated tests.
5. For XR, keep headset orientation under the player's control. Apply spin, lean and landing correction to the board and avatar first. The desktop camera uses a 66.67° base field of view and a temporary boost effect. Evaluate speed cues independently in the headset.

## Build references

- Uploaded archive **bfcm.shopify.com.zip**. SHA-256 `cf33aa6817265fb5296586534ccbc1b0535ae869d465591a7e7d45472aa7e109`. The entry bundle **application-CP57wCWS.js** contains the score accumulator and dependency map.
- [World-DnzF3G8R.js](https://bfcm.shopify.com/cdn/shopifycloud/data_stories_website/assets/World-DnzF3G8R.js) contains the controller, rail planning, input, score integration and course configuration. SHA-256 `061720638ebdaff0d74cb5630b33e4443a3a264cb52981fd4d21123f6ed90e92`.
- [VirtualShadows-DJSTA4Dj.js](https://bfcm.shopify.com/cdn/shopifycloud/data_stories_website/assets/VirtualShadows-DJSTA4Dj.js) contains shared quest, challenge, world selection and trial logic. SHA-256 `67f2571c1761b6d3bed34116ebf66a12154322173dc9e81cb58d441c774114f6`.
- [Game-BfyY2Fvw.js](https://bfcm.shopify.com/cdn/shopifycloud/data_stories_website/assets/Game-BfyY2Fvw.js) and [slowMotion-Un9GlUE3.js](https://bfcm.shopify.com/cdn/shopifycloud/data_stories_website/assets/slowMotion-Un9GlUE3.js) supply additional application and timing context.

The companion **BFCM-tuning.json** contains selected constants in descriptive fields and numerical test cases. It is a reference for an independent implementation. It omits mesh data, animation assets, authored rail paths and the complete decision logic.
