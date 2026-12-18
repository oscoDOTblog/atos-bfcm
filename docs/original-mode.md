# Original mode · 3A.19

**Pause → New original mode**, or add `?original` to the URL. This mode follows the reference game's controls and scoring as closely as the pier allows. Free skate, Trick Session, Score attack and Flow keep their own rules.

The numbers come from reading World-CJfuMeBG.js in the supplied capture. The code is independent, and no archived script or asset ships with the game. Nobody has compared the two side by side yet.

## What changes

| Area | Original mode |
| --- | --- |
| Jump | Hold to crouch, release to jump. Every jump rolls one of six flips and pays when the board leaves the ground. A flip speeds up to 1.75× to fit and becomes an ollie if it still can't. Jumps off a slope carry the climb. |
| Late flip | Press again after 0.25 s with 0.30 s of air left. Pays 1.5×, once per flight. |
| A / D in the air | Spins the board at up to 420°/s. The flight path does not bend. |
| Straight grinds | 25% 50-50, 25% 5-0, 50% nosegrind, rolled once per grind. |
| Sideways grinds | Past about 22° the deck takes the rail as a boardslide. Landing more than 0.30 m off center gives a noseslide if you come up short or a bluntslide if you overshoot. Coming from the other side, or spinning the other way, reverses the slide. Names say frontside or backside, using the reference's own rule: facing down the rail is backside, or frontside on a bluntslide. The reference never shows this on screen. Both directions score as the same trick. There is no tailslide. Hops between rails stay straight up to 45°. |
| Darkslide | A jump that would boardslide rolls over instead, with at least 0.36 s before contact. Coping picks a random boardslide, bluntslide or noseslide. |
| Committing | 0.25 s before a rail, the grind is picked from where the board will point at contact, and the board turns onto it. Spinning after that changes nothing. |
| On a rail | The brake and steering do nothing until you jump. A stall drops you back on the side you came from. Sliding back down an incline turns a frontside slide backside. You can roll onto a flush rail while crouched. |
| Coping | Jumps are not steered toward it, so the board has to reach it. Heading into the bowl passes over it. A grind that slows to 5 m/s rolls into the bowl by itself. |
| Rail ends | A 0.2 m hop that counts as an ollie. |
| Big air | Steep lips, spines and powered rails add a random grab after 0.85 s of flight, sometimes a somersault or a repeated flip. An ollie that lands at least 8.5 m lower always backflips. |
| Walls | Wallplants need a jump off the ground, not a rail or a steep lip. One can land on a rail, and a second wall can follow. Riding into a wall turns you along it with some speed left, and ends a manual. |
| Boost pads | Work in any direction. A jump from one gets 4.5 m/s of extra lift, so a tap clears about 2.5 m instead of 0.8 m. |
| Casper box | 50% primo, 25% casper, 25% nose casper. |
| Switch | An odd half turn lands switch. So does a stalled climb or a square wallplant without steering. The HUD shows **SWITCH**. |
| Standing | The rider starts off the board. Push to run on. Brake to a stop and jump for a standing trick. |
| Pushing | No kicks during a manual, for 0.25 s after landing or on slopes past about 45°. |
| Slopes | Below 6 m/s the board turns toward the fall line. A stalled climb rolls back down. |
| Scoring | One combo for everything. Each repeat of the same trick loses 25%, down to 25%. It banks after 3.36 s of plain riding. No sun chips or multiplier. |
| Rails | Raised rails need a jump. Cables pull toward 9 m/s instead of 12. |

## Dockyard · 3A.20–3A.21

**Pause → Dockyard**, or add `?dockyard` to the URL. The layout is ours. The rules below are the reference's.

| Feature | What it does |
| --- | --- |
| Vertical walls | Ride up, leave the lip 1.2° off the wall and come back down facing forward. Pops push up more than out. Climbing costs half on steep walls, and coming down pumps speed up to about 11 m/s. |
| Spine | Within 30° of square, you lean just enough to land on the other side. Somersaults there are frontflips. |
| Past vertical | Speed holds you on. Run out of it and you drop off. |
| Rounded corners | The half-pipe's west wall turns its north-west corner, and the wave curls round a bowl corner at its west end. Riding along a corner holds you on as well. |
| Bending an air | A vertical air that would come down behind its wall tries turning 15° to 135° back toward the bowl, then a pull back over it, and keeps whichever lands best. |
| Big tricks | Double to quadruple flips, backflips and frontflips all come out of the half-pipe, spine and crane. |
| Crane rail | Speeds up along its arm and throws a full jump. Ours tops out at 20 m/s. The reference's reaches 56 m/s in a much bigger level. |
| Launch pad | Aims you at the tower. Speed going in decides how far you get, and 12 m/s is enough. Plays a Method, then a Judo. |
| Fans | Lift you for 3.5 m, then you coast higher. |
| Belts | Carry you at 2.25 m/s, up to the tower on one of them. |
| Low gravity | Half the pull on the tower and below its waterfall. Jumps keep their full push. |

**Goals.** Eight challenges, saved as you go. The gate run has 13 gates with 12 to 16 seconds for each leg, and all but two gates give a 5 m/s push. The points run needs 10,000 in 60 seconds, then asks you to beat yourself.

**Camera.** Standing still, drag with the mouse, roll the wheel or push the gamepad's right stick to look round the rider. Riding off swings the camera back behind you over 0.9 s.

**Headset.** A panel below your view shows the score, the current line, the race clock and an arrow to the next gate. It follows your head when you turn more than about 20°.

**Landing nudge.** A jump can turn up to 10° to land on a nearby slope. It leaves rails, walls and slide boxes alone. This works on the pier too.

## Still different

- **Bowls.** The pier's bowls stay at 48° on a height field. Only the Dockyard has vertical walls and rounded corners.
- **Bending an air.** The reference also tries small tilts of the takeoff and checks a bowl's coping. Ours tries the turns and pulls only.
- **Dips.** The reference can hold a jump until you are out of a dip.
- **Belts.** Ours bring you up to speed over half a second. There are no crates on them.
- **Pads and fans.** Pads are flat panels or one ramp. A flat pad boosts whichever way you are going.
- **Headset.** The panel has not been tried on a Quest.
- **Animation.** Poses are procedural. A standing rider steps off beside the board.
- **Clock.** 120 Hz here, 50 Hz there.

## For developers

`src/original.ts` picks tricks and scores them. `Rider.original` turns on the movement rules in `src/skate.ts`. `new Run(start, false, false, true, seed)` starts a run whose random tricks repeat, and the ride lab saves that seed with each recording. See [the Original tests](../tests/original.test.mjs) and [the Dockyard tests](../tests/dockyard.test.mjs).
