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
| Restart | R | Select the mode again |

Holding a crouch builds speed once rolling. A sustained turn tightens the carve. Steer to either side while popping off a rail to clear it. Rolling off a ledge gives you 0.25 seconds to jump.

Free skate is unlimited. **90s score attack** starts on the first push, crouch or jump. Land moving tricks, slide and collect chips within 2.6 seconds to chain points up to 8×. Timed personal bests stay in this browser when local storage is available.

## Try the bridge

- **Ride over it.** Open Pause → **Free skate from the bridge ramp** and hold W or Ride. Follow the white chevrons from the west bank across the teal deck. R restarts from the same entrance.
- **Ride under it.** Choose **New free skate** and hold a straight line through the first boost. The fourth chip is under the deck. Crossing above it leaves it in place.
- **Compare approaches.** Coast slowly over a lip, then repeat with a boost. Speed and curvature control release. The rider angles toward the landing surface and compresses on impact. Coming out of a dip with little steering adds a small pump.

## Shared park

Run `PIER_SHARED=1 npm run dev` and open two tabs. Move off the spawn point to see the other rider. The pause menu reports the connection count. Up to 12 riders on one Vite instance exchange positions and trick poses over a same-origin WebSocket. Scores, clocks, pause state and collectibles are local. No accounts, matchmaking or persistent backend. This relay is for trusted development sessions. Default static builds run solo.

## Moving the controller into TO//FLOW

- **src/skate.ts** exports Rider, Course, Controls and a 120 Hz step. Feed it a height sampler, bounds, rails and pads in metres. Accumulate seconds from the host update. Pass `crouch` while held and pulse `jump` for one step on release. Call `cancelJump()` on interruption. Copy **src/motion.ts** and **src/terrain.ts** alongside the controller for motion, contact and prediction. The landing callback receives move and base points. The controller has no browser, rendering or scoring imports.
- **src/course.ts** supplies the park. Rendering and simulation share the same banks and heights. The original height field is the base layer. Optional `Course.surfaces` supplies floor and swept capsule queries for stacked surfaces. Rails are still straight and Z-aligned.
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

The Node tests cover tuning measurements, ramp launches, landing awards, charged and buffered jumps, rail assistance and exits, combo limits, course bounds and the timer. [Terrain tests](tests/terrain.test.mjs) cover stacked routes, thin walls, overhead impacts, slope momentum, crest release and landing prediction. The production build includes type checking. Vite reports a large main chunk from the SDK dependency graph. Benchmark on device before merging into a headset release.
