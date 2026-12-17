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

Multi-flips and somersaults rarely appear on the pier, because it has no tall drops. The tests use taller courses.

## Still different

- **Vert air and riding past vertical.** Walls are limited to 60° and a height field. This is the next step.
- **Climbing.** The reference cuts uphill gravity by 30–50%, and damps upward speed off shallow crests. Both affect how high a bowl throws you, so they belong with vert air.
- **Committing to a rail.** The reference turns the board onto its stance over the last 0.25 s. Here the stance is read at contact.
- **Landing nudge.** The reference can turn a jump by up to 10° so it lands on a nearby slope. Here jumps only bend toward rails.
- **Low ramps.** The reference pops straight up off kickers under about 1.6 m and can hold a jump through a dip. The pier's banks are taller.
- **Surfaces.** No wind vents, targeted launches, conveyors or low gravity.
- **Input.** No regular gamepads or swipe-up jump on touch.
- **Animation.** Poses are procedural. A standing rider steps off beside the board.
- **Clock.** 120 Hz here, 50 Hz there.

## For developers

`src/original.ts` picks tricks and scores them. `Rider.original` turns on the movement rules in `src/skate.ts`. `new Run(start, false, false, true, seed)` starts a run whose random tricks repeat, and the ride lab saves that seed with each recording. See [the tests](../tests/original.test.mjs).
