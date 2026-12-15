# Tideline · Sunset Pier

An original arcade skatepark for browser and experimental WebXR play. Built with IWSDK 1.2.0, its matching Three.js fork and TypeScript. The scene, skater, board, effects and sounds are generated in code.

![A skater at the starting line on Sunset Pier](docs/sunset-pier.jpg)

[Phase roadmap](docs/roadmap.md) · [Physics and gameplay analysis](docs/BFCM-physics-and-gameplay.md) · [Tuning and test cases](docs/BFCM-tuning.json)

## Play

Use Node 22.18+ and WebGL 2.

```sh
npm ci
npm run dev
```

Open the local URL printed by Vite. Hold W to take the first boost straight over the orange bank. Steer toward a yellow rail, hold Jump to crouch, then release in line with it. A tap pops about 0.8 m on flat ground. A half-second hold reaches about 1.27 m. Watch the pop percentage as you charge. Collect 15 sun chips to refresh the course and earn a set bonus.

| Action | Keyboard | Touch |
| --- | --- | --- |
| Tap to push, hold to repeat / brake | W / S or up / down | Ride / Brake |
| Steer | A / D or left / right | Arrows |
| Charge and pop, including off a rail | Hold and release Space | Hold and release Jump |
| Pause or select mode | Escape or pause icon | Pause icon |
| Recover without restarting | Backspace | Pause → Recover rider |
| Restart | R | Select the mode again |

Holding a crouch builds speed once rolling. A sustained turn tightens the carve. Steer to either side while popping off a rail to clear it. Rolling off a ledge gives you 0.25 seconds to jump.

Free skate is unlimited. **90s score attack** starts on the first push, crouch or jump. Land moving tricks, slide and collect chips within 2.6 seconds to chain points up to 8×. Timed personal bests stay in this browser when local storage is available.

## Try continuous lines

Open Pause and choose a **Free skate start**. Each button starts a fresh run. Press R to retry from the same spot. The bowls and rail gap are behind the original starting line, so you can also skate there during score attack.

| Start | What to try |
| --- | --- |
| Rail gap | Hold W or Ride. Follow the first gold rail up the bend and stay straight across the striped gap to catch the second rail. Repeat with a hard turn in the air to miss it. |
| Twin bowls | Hold W or Ride from the drop-in. Aim across the gold stripe to clear the spine and land in the other bowl. Turn early to carve along the blue wall instead. |
| Curved coping | Hold W or Ride onto the gold rim. Steer right as you pop to drop into the bowl. |
| Wallplant | Ride toward the two red diamonds on the bridge pillar. Tap Jump at the white arrow. A successful plant pauses for 0.15 seconds, reflects the rider at 80% speed and earns 300 base points on landing. |

Use **Recover rider** to return to the last clear stretch at rest. If you keep pushing against a support, recovery looks for a clear exit after about 0.75 seconds. The run keeps its points and chips, and the timer continues.

## Try the bridge

- **Ride over it.** Open Pause → **Bridge ramp** and hold W or Ride. Follow the white chevrons from the west bank across the teal deck. R restarts from the same entrance.
- **Ride under it.** Choose **New free skate** and hold a straight line through the first boost. The fourth chip is under the deck. Crossing above it leaves it in place.
- **Compare approaches.** Coast slowly over a lip, then repeat with a boost. Speed and curvature control release. The rider angles toward the landing surface and compresses on impact. Coming out of a dip with little steering adds a small pump.

## Shared park

Run `PIER_SHARED=1 npm run dev` and open two tabs. Move off the spawn point to see the other rider. The pause menu reports the connection count. Up to 12 riders on one Vite instance exchange positions and trick poses over a same-origin WebSocket. Scores, clocks, pause state and collectibles are local. No accounts, matchmaking or persistent backend. This relay is for trusted development sessions. Default static builds run solo.

## Moving the controller into TO//FLOW

- **src/skate.ts** exports Rider, Course, Controls and a 120 Hz step. Feed it a height sampler, bounds, rails and pads in metres. Accumulate seconds from the host update. Pass `crouch` while held and pulse `jump` for one step on release. Call `cancelJump()` on interruption. Copy **src/motion.ts**, **src/rails.ts** and **src/terrain.ts** alongside the controller for motion, contact and prediction. The landing callback receives move and base points. The controller has no browser, rendering or scoring imports.
- **src/course.ts** supplies the park. Rendering and simulation share the same banks and heights. The original height field is the base layer. Optional `Course.surfaces` supplies floor and swept capsule queries for stacked surfaces. The optional spine describes two adjacent bowls centered at opposite X offsets of one radius. They share a lip at X = 0.
- **src/rails.ts** accepts the original straight rails or an ordered list of world-space `points` with x, y and z coordinates. Each pair needs horizontal separation. Static path lengths and tangents are cached by rail identity. Use a new object when replacing a path. Landing assistance preserves along-rail velocity, checks the flight and 1.5 m of runout, then checks again within 0.25 seconds of contact. A hard turn cancels the catch.
- **src/mesh.ts** implements those queries using a static Three.js triangle mesh and `three-mesh-bvh`. Pass a world-space BufferGeometry to `new MeshSurfaces(geometry)` once and attach it to the course. Use outward-facing triangles, including sides and a bottom for solid decks. The rider uses upward faces within 60° of level for support. Its fourth constructor argument selects the starting elevation when multiple floors overlap. **src/bridge.ts** supplies the playable example.
- **src/terrain.ts** samples the center and four corners of the board, tracks slope changes and predicts touchdown. Mesh walls and ceilings use an upright capsule with a 0.22 m radius, extending from 0.15 m to 1.95 m above the board. This clearance fits the Tideline avatar. The base sampler still represents continuous rideable terrain. Use mesh colliders for walls and overhangs.
- **src/main.ts** creates the IWSDK World, registers SkateSystem, polls input and drives the chase camera or XR origin. Keep built-in locomotion off while this system owns movement. **src/run.ts** handles arcade rules independently.
- **src/park.ts**, **src/avatar.ts** and **src/art.ts** are replaceable Three.js visuals. Static geometry uses merged vertex colors and a cached shadow map.

## Experimental headset path

Serve over HTTPS or a trusted localhost connection on an immersive VR browser. From pause select **Enter VR** to start a new first-person free skate. Point the left stick relative to the direction you face, release to brake, and hold and release either trigger to jump. View direction stays with the headset. Use the system menu to exit. The score HUD and menus are desktop/mobile only. Board pitch, roll and impact compression affect the third-person avatar. The headset keeps control of its orientation. Continuous acceleration, jumps and rebounds have not been validated for Quest comfort or frame rate.

## Verify

```sh
npm test
npm run build
npm run preview
```

The Node tests cover tuning measurements, ramp launches, landing awards, charged and buffered jumps, rail assistance and exits, combo limits, course bounds and the timer. [Terrain tests](tests/terrain.test.mjs) cover stacked routes, thin walls, overhead impacts, slope momentum, crest release and landing prediction. [Line tests](tests/lines.test.mjs) exercise the practice starts, deliberate misses, direction changes, obstructed landings and recovery. The production build includes type checking. Vite reports a large main chunk from the SDK dependency graph. Benchmark on device before merging into a headset release.
