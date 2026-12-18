# Tideline · Sunset Pier

An original arcade skatepark for browser and experimental WebXR play. Built with IWSDK 1.2.0, its matching Three.js fork and TypeScript. The scene, skater, board, effects and sounds are generated in code.

![A skater at the starting line on Sunset Pier](docs/sunset-pier.jpg)

[Phase roadmap](docs/roadmap.md) · [Original mode](docs/original-mode.md) · [Skating changes and replay lab](docs/physics-v2.md) · [Mechanics audit](docs/rail-feel.md) · [Physics and gameplay analysis](docs/BFCM-physics-and-gameplay.md) · [Tuning and test cases](docs/BFCM-tuning.json)

## Rail playground

Open `/playground` on the same host, including a Vercel preview. For example, use `http://localhost:5173/playground` with the development server. This separate Three.js page uses the same board and fixed-step rider as Sunset Pier without loading IWSDK, multiplayer, scoring or the full park.

1. Select **Defaults**, **Straight**, then **Run 100 ms test**. Both riders start 60 cm off the centerline at 8 m/s, jump and steer left for 12 simulation ticks. The original controller cancels the catch. Experimental catches at tick 53. The displayed time starts at tick zero. This is one controlled case.
2. Choose **Current** or **Experimental** to inspect either rider during or after the same run. Choose **¼× slow** before replaying to see where their paths diverge. Try the test with other offsets or rail layouts. The button keeps your tuning.
3. Press **R** to line up again. With **Flow mechanics** on, Experimental jumps as soon as you press **Space**. Let go quickly for a 0.8 m hop or keep holding for the full 1.27 m. Current and Experimental with Flow off keep tap to jump, or hold to charge and release to pop. Hold **W** to push, **S** to brake and **A/D** to steer. Try steering out during a jump or popping sideways off the rail. Touch controls support simultaneous steer and jump.
4. Press **P** to pause or resume, **.** for one 120 Hz step and **C** for angled, chase or side view. The test freezes after one second. Restart and ride freely to follow the full transfer. **Back to pier** returns to the main game.

Speed and offset restart both riders. Attraction and radius tune the experimental controller during manual riding. Adjust either before running the scripted test to compare a new setting. The cyan strip shows the assist search width. Board angle, speed, runout and clearance also affect eligibility. Zero attraction disables magnetic guidance while leaving direct deck contact possible. Yellow dots show an estimated jump assuming the current heading and target. The gold ring predicts a landing and a green flash confirms contact.

### Flow lines · 3A.14–3A.15

Five layouts test whether lines chain into each other. Each one works with **Ride line**, which jumps on, pops in every gold boost window and, on the circuit, takes the shortcut on alternate laps. Press any key to take over.

| Layout | What to try |
| --- | --- |
| Parallel | Pop with A or D held to switch lanes. Pop straight to regrind the same rail. |
| Staircase | Roll off the deck. Each rail end drops onto the next and the descent adds speed. |
| Fork | Hold A, D or nothing before the node to take the left, right or straight branch. |
| Spiral | Hold a grind through nearly two tightening turns. |
| Flow circuit | Ride a 90 m loop of rails with no ground contact. Hold A at the first node for the shortcut. |

The caption turns gold in the last 0.3 s before a rail end. Jump then for up to 1.5 m/s more speed, capped at 14 m/s. Rolling off an end without jumping is a low 0.2 m hop that reaches the next segment. With Flow on, a square stance grinds with less drag, catches keep at least 97% of approach speed, air steering is stronger and crooked landings lose half as much speed. The camera looks ahead along the rail or toward a targeted landing, widens with speed and dips briefly on hard landings. Turn **Flow mechanics** off to compare with the 3A.13 controller. The pier game does not use any of this yet.

### Sandbox · 3A.16

**Sandbox** is a small connected park with no objectives. Full-width 2 m quarter pipes close both ends of the plaza. In between are a funbox in the start lane, a 1.2 m platform with a ramp and a hubba rail down its side, a 1.6 m bowl with a curved rail around it, a pyramid, a flat bar and six ledges with grindable inner edges.

With Flow on, the rider follows terrain the way a board does. Gravity across your heading turns you toward the fall line, so a carve up a quarter pipe or bowl wall comes back down by itself. If you run out of speed facing uphill, you revert and roll back down fakie. Ledge and platform sides block you like walls, so you need an ollie to get on top. Flow off keeps the old behavior, which stalls on a slope.

### Game feel · 3A.17

Steel rails throw orange sparks and ledges throw a few grey ones. Above 9 m/s, two faint trails follow the wheels. A landing after at least 0.3 s in the air, with no twist to correct and a soft impact, counts as clean: a green ring pulses and the caption counts it. A hard landing pulses white. Every sound is synthesized: wheel roll pitched by speed, steel and concrete grinds, a catch click, a landing thump, a boost chime and a revert tap. Sound starts on your first key or tap. Turn it off under **Overlays**.

See [playground tests](tests/playground.test.mjs), [flow tests](tests/flow.test.mjs), [sandbox tests](tests/sandbox.test.mjs), [feel tests](tests/feel.test.mjs) and [the rollout plan](docs/roadmap.md).

## Flow rider on the pier · 3A.18

Open **Pause → Flow rider** or add `?flow` to the URL to skate Sunset Pier with the playground's Flow rider. The choice is remembered in this browser. Flow brings press-to-jump, fall-line carving and reverts on the banks and bowls, grind boosts, softer landings, and wheel, landing and boost sounds. The mode label shows **· FLOW**. Score attack keeps a separate timed best for Flow runs, so classic bests stay comparable. Holding Ride takes the same rail lines from every practice start in both modes.

## Original mode · 3A.19

Open **Pause → New original mode** or add `?original` to the URL. One jump button does everything. Each jump rolls a flip, big air adds grabs and somersaults, the angle of the board decides the grind, and A / D only spin you in the air. All points go into one combo. The rider starts off the board, so push to step on. Practice starts keep the mode. At Rail gap you need to jump for the first rail. See [what matches the reference and what doesn't](docs/original-mode.md).

### Dockyard

**Pause → Dockyard**, or add `?dockyard` to the URL. This second park is for Original mode only. It has a vertical half-pipe with a spine, a wave that leans past vertical, a crane rail, fans, belts, an aimed launch pad and a low-gravity waterfall. Pause there for eight challenges, a 13-gate run and a 60-second run at 10,000 points. Progress and bests are saved in this browser.

A gamepad works in every mode: left stick or D-pad to ride, any face button except Y, shoulder or trigger to jump, Y to recover and Start to pause. In Original mode you can also hold the right side of a touchscreen to crouch and flick up to jump.

## Play

Use Node 22.18+ and WebGL 2.

```sh
npm ci
npm run dev
```

Open the local URL printed by Vite. For a repeatable rail test, append `?lab` and select **S-turn**. Use **Replay** to compare board timing and camera settings.

Hold W to take the first boost straight over the orange bank. Steer toward a yellow rail, hold Jump to crouch, then release in line with it. A tap pops about 0.8 m on flat ground. A half-second hold reaches about 1.27 m. Watch the pop percentage as you charge. Collect 15 sun chips to refresh the course and earn a set bonus.

| Action | Keyboard | Touch |
| --- | --- | --- |
| Tap to push, hold to repeat / brake | W / S or up / down | Ride / Brake |
| Steer | A / D or left / right | Arrows |
| Charge and pop, including off a rail | Hold and release Space | Hold and release Jump |
| Pause or select mode | Escape or pause icon | Pause icon |
| Recover without restarting | Backspace | Pause → Recover rider |
| Restart | R | Select the mode again |

On touch, tap Ride to cruise toward 12 m/s. Hold Brake to slow down and release it to keep the lower pace. Braking below 1.5 m/s cancels cruise. On keyboard, release W to coast. Crouch without pushing to build speed once rolling. A sustained turn tightens the carve. Steer to either side while popping off a rail to clear it. Rolling off a ledge gives you 0.25 seconds to jump.

Free skate is unlimited. **90s score attack** starts on the first push, crouch or jump. Land moving tricks, slide and collect chips within 2.6 seconds to chain points up to 8×. Timed personal bests stay in this browser when local storage is available.

## Trick Session

Open **Pause → New trick session** for untimed, player-controlled tricks. To practice a particular line, reopen Pause and choose a start. Each start resets the run and keeps the trick rules. **New free skate** and **90s score attack** return to automatic tricks and the original multiplier. Timed bests still belong to Score Attack.

| Action | Keyboard | Touch | When to use it |
| --- | --- | --- | --- |
| Ollie | Release Space | Release Jump | Get rolling first. A plain moving pop earns 50 points. |
| Flip | J | Flip | Press at takeoff for a kickflip. Steer left for a hardflip or right for a 360 flip. |
| Late flip | J after takeoff | Flip after takeoff | Wait at least 0.18 s and leave 0.30 s of air. Charge your pop to widen the window. Late flips earn 1.5×. |
| Grab | Hold K | Hold Grab | Hold for at least 0.12 s in the air. Choose Indy with neutral steering, Method with left or Nose Grab with right. A grab can follow a completed flip. |
| Spin | Hold L | Hold Spin | Steer in flight for a gradual spin, or hold Spin for immediate rotation. Left reverses direction. Each half-turn counts on a ground landing with 35° of tolerance. |
| Manual | Hold M | Hold Manual | Roll without braking or crouching. Balance starts after 0.20 s and links the line. Scoring starts 0.72 s later. |
| Balance | Double-tap W or S and hold | Double-tap Ride or Brake and hold | Press again within 175 ms. Forward gives a nose manual and back a manual. Catch a rail in balance for a nosegrind or 5-0. |
| Rail | K or J | Grab or Flip | Select a boardslide or darkslide at contact or in the final 0.25 s of a guided approach. Otherwise board angle and contact choose the stance. |

For a second set of tricks, hold Manual as you press Flip or Grab in the air. To use Brake as a modifier, press it after takeoff and release before landing. Press Jump again more than 0.25 s into a long flight for a late flip with at least 0.30 s remaining.

| Buttons in air | Left | Straight | Right |
| --- | --- | --- | --- |
| Flip | Hardflip | Kickflip | 360 Flip |
| Manual + Flip | Varial Kickflip | 360 Shuv-it | Impossible |
| Grab | Method | Indy | Nose Grab |
| Manual + Grab | Melon | Mute | Stalefish |
| Brake + Grab | Crossbone | Tail Grab | Judo |
| Brake + Manual + Grab | Tuck Knee | Tuck Knee | Tuck Knee |

**First line to try.** Pick **Twin bowls** and hold Ride or W. Before you reach the gold stripe, hold Flip, Grab and Spin. The flight across the spine has room for all three. Release them after landing and ride on flat ground to bank. For a simpler line, pick **Rail gap** and hold Flip through the first catch for a darkslide.

The panel below your score shows pending points, the latest trick and its repeat percentage. Each repeat in one line pays 75%, then 50%, then 25% thereafter. A held trick keeps the percentage it started with. Landed tricks bank together after 3.36 seconds on the ground without a manual. A new flight, grind or active manual resets the countdown. Recovery discards the open line. Chips and full sets score immediately and stay collected under the usual set rules. The session score is local to the current run.

## Try continuous lines

Open Pause and choose a **Free skate start**. Each button starts a fresh run. Press R to retry from the same spot. The bowls and rail gap are behind the original starting line, so you can also skate there during score attack.

| Start | What to try |
| --- | --- |
| Roll-on rail | Hold W or tap Ride. The low end leads directly into a grind. Pop straight to rejoin, or steer while popping to leave the rail. |
| Rail gap | Hold W or Ride. Follow the first gold rail up the bend and stay straight across the striped gap to catch the second rail. A short steering tap keeps the line. Hold a hard turn in the air for at least 0.10 s to miss it. |
| Twin bowls | Hold W or Ride from the drop-in. Aim across the gold stripe to clear the spine and land in the other bowl. Turn early to carve along the blue wall instead. |
| Curved coping | Ride onto the gold rim. Hold right once attached to tip into the bowl. For a stall, release Ride and brake on the rim. Jump during the stall or let the board roll in. |
| Cable run | Hold W or tap Ride. The turquoise rail launches you onto the striped cables. Stay straight through the gap for **Cables linked!** Hold Jump after attaching to the launch rail for a higher pop. |
| Casper box | Hold W or tap Ride. Tap Jump on the white arrows when **Jump now** appears. Land on the dark top and steer to spin. Brake, press Enter, pop or ride off the end to flip back. |
| Wallplant | Ride toward the two red diamonds on the bridge pillar. Tap Jump at the white arrow. A successful plant pauses for 0.15 seconds, reflects the rider at 80% speed and earns 300 base points on landing. |

**Box choices.** In Trick Session, release Jump with no modifier for Casper. Hold Manual for Nose Casper or Grab for Primo at release. A roll across the box earns no slide. A slide earns 150 points and 125 per second, plus 100 for each credited half-turn before repeat penalties. A cable grind earns 1.5× its normal start and held points. Linking two distinct cables without touching down gives a cue. The link itself adds no bonus.

Use **Recover rider** to return to the last clear stretch at rest. If you keep pushing against a support, recovery looks for a clear exit after about 0.75 seconds. The run keeps its points and chips, and the timer continues.

## Try the bridge

- **Ride over it.** Open Pause → **Bridge ramp** and hold W or Ride. Follow the white chevrons from the west bank across the teal deck. R restarts from the same entrance.
- **Ride under it.** Choose **New free skate** and hold a straight line through the first boost. The fourth chip is under the deck. Crossing above it leaves it in place.
- **Compare approaches.** Coast slowly over a lip, then repeat with a boost. Speed and curvature control release. The rider angles toward the landing surface and compresses on impact. Coming out of a dip with little steering adds a small pump.

## Shared park

Run `PIER_SHARED=1 npm run dev` and open two tabs. Move off the spawn point to see the other rider. The pause menu reports the connection count. Up to 12 riders on one Vite instance exchange positions and trick poses over a same-origin WebSocket. Scores, clocks, pause state and collectibles are local. No accounts, matchmaking or persistent backend. This relay is for trusted development sessions. Default static builds run solo.

## Moving the controller into TO//FLOW

- **src/skate.ts** exports Rider, Course, Controls and a 120 Hz step. Feed it a height sampler, bounds, rails and pads in metres. Accumulate seconds from the host update. Pass `crouch` while held and pulse `jump` for one step on release. Call `cancelJump()` on interruption. Copy **src/motion.ts**, **src/box-slide.ts**, **src/rails.ts** and **src/terrain.ts** alongside the controller for motion, contact and prediction. The landing callback receives move and base points. The controller has no browser, rendering or scoring imports.
- **src/course.ts** supplies the park. Rendering and simulation share the same banks and heights. The original height field is the base layer. Optional `Course.surfaces` supplies floor and swept capsule queries for stacked surfaces. The optional spine describes two adjacent bowls centered at opposite X offsets of one radius. They share a lip at X = 0.
- **src/rails.ts** accepts the original straight rails or an ordered list of world-space `points` with x, y and z coordinates. Each pair needs horizontal separation. Static path lengths and tangents are cached by rail identity. Use a new object when replacing a path. Landing assistance preserves along-rail velocity, checks the flight and 1.5 m of runout, then checks again within 0.25 seconds of contact. Independent contact tests can recover a missed prediction. See the [rail tests](tests/rail-feel.test.mjs).
- **src/vert.ts** holds curved walls. Give `Course.walls` a profile, a heading and a length, and the rider rides its flattened sheet. `Course.fans`, `belts`, `light` and a pad's `target` add the moving and low-gravity surfaces. **src/dockyard.ts** uses all of them, and **src/goals.ts** holds the challenges, races and ball without any rendering.
- **src/mesh.ts** implements those queries using a static Three.js triangle mesh and `three-mesh-bvh`. Pass a world-space BufferGeometry to `new MeshSurfaces(geometry)` once and attach it to the course. Use outward-facing triangles, including sides and a bottom for solid decks. The rider uses upward faces within 60° of level for support. Its fourth constructor argument selects the starting elevation when multiple floors overlap. **src/bridge.ts** supplies the playable example.
- **src/rails.ts** also exports Cable. Create one per span per run. Advance each cable by one fixed step before ticking the rider. Pass the same objects to the renderer. A powered polyline uses `drive` with a start distance, target speed and acceleration. See [advanced line tests](tests/advanced-lines.test.mjs).
- **src/terrain.ts** samples the center and four corners of the board, tracks slope changes and predicts touchdown. Mesh walls and ceilings use an upright capsule with a 0.22 m radius, extending from 0.15 m to 1.95 m above the board. This clearance fits the Tideline avatar. The base sampler still represents continuous rideable terrain. Use mesh colliders for walls and overhangs.
- **src/tricks.ts** owns the optional scoring rules. Use `new Run(spawn, true)` for a trick session. A standalone host can pass `session.landed` to the rider and call `session.tick(rider, input)` once after each physics step. Its return value is the newly banked score. Render `session.pose` separately from the camera.
- **src/main.ts** creates the IWSDK World, registers SkateSystem, polls input and drives the chase camera or XR origin. Keep built-in locomotion off while this system owns movement. **src/run.ts** handles arcade rules independently.
- **src/park.ts**, **src/avatar.ts** and **src/art.ts** are replaceable Three.js visuals. Static geometry uses merged vertex colors and a cached shadow map.

## Experimental headset path

Serve over HTTPS or a trusted localhost connection on an immersive VR browser. From pause select **Enter VR** to start a first-person run from the current start. Select Trick Session before entering VR for manual trick controls. The experimental mapping uses the first and second face buttons on the right controller for Flip and Grab, and the corresponding left buttons for Spin and Manual. Point the left stick relative to the direction you face, release to brake, and hold and release either trigger to jump. View direction stays with the headset. Use the system menu to exit. A panel below your view shows the score, the line, the race clock and an arrow to the next gate. Menus are desktop/mobile only. Board pitch, roll and impact compression affect the third-person avatar. The headset keeps control of its orientation. Continuous acceleration, jumps and rebounds have not been validated for Quest comfort or frame rate.

## Verify

```sh
npm test
npm run build
npm run preview
```

The Node tests cover tuning measurements, ramp launches, landing awards, charged and buffered jumps, rail assistance and exits, combo limits, course bounds and the timer. [Terrain tests](tests/terrain.test.mjs) cover stacked routes, thin walls, overhead impacts, slope momentum, crest release and landing prediction. [Line tests](tests/lines.test.mjs) exercise the practice starts, deliberate misses, direction changes, obstructed landings and recovery. [Trick tests](tests/tricks.test.mjs) cover timing, combined moves, repeat penalties, banking and separation from timed runs. The production build includes type checking. Vite reports a large main chunk from the SDK dependency graph. Benchmark on device before merging into a headset release.
