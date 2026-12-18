import test from 'node:test'
import assert from 'node:assert/strict'
import { Run } from '../src/run.ts'
import { Rider, step } from '../src/skate.ts'
import { Cable, atDistance } from '../src/rails.ts'
import { Recording, replay } from '../src/replay.ts'
import { stepOn } from '../src/motion.ts'
import {
  OriginalSession,
  deckStance,
  easeSteer,
  extraTurns,
  flipRate,
  multiple,
  slideName,
  somersaultTurns,
} from '../src/original.ts'
import { Combo, flips, grabs } from '../src/tricks.ts'
import * as course from '../src/course.ts'
import tuning from '../docs/BFCM-tuning.json' with { type: 'json' }

const idle = { turn: 0, push: 0, jump: false }
const go = { ...idle, push: 1 }
const tap = { ...idle, jump: true }
const open = { x: 2, z: 28, yaw: 0 }
const starts = [
  course.spawn,
  course.lineSpawn,
  course.rollSpawn,
  course.bridgeSpawn,
  course.bowlSpawn,
  course.copingSpawn,
  course.cableSpawn,
  course.boxSpawn,
  course.wallSpawn,
]
const original = (start = open, seed = 1) => new Run(start, false, false, true, seed)
function rolling(speed, seed, start) {
  const run = original(start, seed)
  run.rider.standing = false
  run.rider.speed = speed
  return run
}
function advance(run, n, input = idle) {
  for (let i = 0; i < n; i++) run.tick(input)
}
// A bare rider and session on any height field.
function scene(track, speed, seed = 1) {
  const full = { halfWidth: 500, halfLength: 500, rails: [], boosts: [], ...track }
  const rider = new Rider(full, 0, 0)
  rider.original = true
  rider.speed = speed
  const session = new OriginalSession(seed)
  const tick = (input = idle) => {
    const filtered = session.filter(rider, input)
    rider.tick(full, filtered, session.landed)
    return session.tick(rider, filtered)
  }
  return { rider, session, tick }
}
const near = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) <= e, `${a} differs from ${b}`)

test('jump rolls all six flips, pays at takeoff and ignores the trick buttons', () => {
  const seen = new Map()
  for (let seed = 0; seed < 600; seed++) {
    const run = rolling(5, seed)
    run.tick({ ...tap, flip: true, grab: true, spin: true })
    const { combo, label } = run.tricks
    seen.set(label, (seen.get(label) ?? 0) + 1)
    assert.equal(combo.pending, tuning.scoring.flipPoints[label], 'credited on the jump')
  }
  assert.deepEqual([...seen.keys()].sort(), Object.keys(flips).sort())
  for (const n of seen.values()) assert.ok(n > 65 && n < 140, 'roughly even: ' + n)
})

test('repeats lose a quarter each and one line banks after 3.36 seconds', () => {
  const run = rolling(8, 3)
  const counts = {}
  let expected = 0
  for (let i = 0; i < 12; i++) {
    run.rider.speed = 5
    run.rider.z = 28
    run.tick(tap)
    const name = run.tricks.label
    const factor = Math.max(0.25, 1 - 0.25 * (counts[name] ?? 0))
    counts[name] = (counts[name] ?? 0) + 1
    expected += flips[name] * factor
    advance(run, 80)
    near(run.tricks.combo.pending, expected)
  }
  assert.equal(run.score, 0)
  advance(run, Math.ceil(tuning.scoring.bankDelay / step) + 1)
  assert.equal(run.score, Math.round(expected))
})

test('steering in the air only spins the board', () => {
  for (const classic of [false, true]) {
    const run = classic ? new Run(open) : rolling(6, 1)
    run.rider.speed = 6
    run.tick(tap)
    const { yaw } = run.rider
    advance(run, 40, { ...idle, turn: 1 })
    assert.ok(run.rider.air)
    if (classic) assert.ok(run.rider.yaw - yaw > 0.1, 'classic still bends the path')
    else {
      near(run.rider.yaw, yaw)
      assert.ok(run.rider.boardSpin > 1.5)
    }
  }
})

test('a half turn lands switch and another brings the rider back', () => {
  const run = rolling(6, 1)
  for (const switched of [true, false]) {
    run.rider.speed = 6
    run.tick({ ...tap })
    while (run.rider.air) run.tick({ ...idle, turn: run.rider.boardSpin < 2.5 ? 1 : 0 })
    assert.equal(run.rider.fakie, switched)
    assert.match(run.tricks.combo.last, / \+ 180$/)
    advance(run, 60)
  }
})

test('the deck angle and offset choose the grind', () => {
  const at = (degrees, offset = 0, rest = {}) =>
    deckStance({ angle: (degrees * Math.PI) / 180, offset, assisted: true, hop: false, ...rest })
  for (const d of [0, 10, -22, 180, 160]) assert.equal(at(d), 'straight')
  for (const d of [24, 90, -90, 150]) assert.equal(at(d), 'Boardslide')
  // Short of the rail the leading tip reaches it. Past it, the tail.
  assert.equal(at(90, -0.5), 'Noseslide')
  assert.equal(at(90, 0.5), 'Bluntslide')
  assert.equal(at(-90, 0.5), 'Noseslide')
  // Hopping between rails takes the nearest square stance.
  assert.equal(at(40, 0, { hop: true }), 'straight')
  assert.equal(at(50, 0, { hop: true }), 'Boardslide')
  assert.equal(at(90, 0.35, { assisted: false }), 'Bluntslide')
})

test('straight grinds roll 25% 50-50, 25% 5-0 and 50% nosegrind', () => {
  const seen = { '50-50': 0, '5-0': 0, Nosegrind: 0 }
  const runs = 400
  for (let seed = 0; seed < runs; seed++) {
    const run = rolling(8, seed, { x: -19, z: 30, yaw: Math.PI })
    while (!run.rider.rail) run.tick(idle)
    seen[run.tricks.pose.name]++
  }
  assert.ok(Math.abs(seen['50-50'] / runs - 0.25) < 0.07, JSON.stringify(seen))
  assert.ok(Math.abs(seen['5-0'] / runs - 0.25) < 0.07, JSON.stringify(seen))
  assert.ok(Math.abs(seen.Nosegrind / runs - 0.5) < 0.08, JSON.stringify(seen))
})

// One long rail crossed at an angle, 1.2 m to the side of the rider.
function crossing(degrees, seed = 1) {
  const rail = { x: 1.2, start: -40, end: 40, y: 0.5 }
  const s = scene({ height: () => 0, rails: [rail] }, 6, seed)
  s.rider.yaw = (degrees * Math.PI) / 180
  return s
}
test('a jump that would boardslide rolls into a darkslide instead of a flip', () => {
  const s = crossing(30)
  s.tick(tap)
  assert.equal(s.rider.dark, true)
  assert.equal(s.session.combo.count, 0, 'no flip or ollie is paid')
  while (s.rider.air) s.tick()
  assert.ok(s.rider.rail)
  assert.equal(s.session.pose.name, 'Darkslide')
  const held = 1 / step
  for (let i = 0; i < held; i++) s.tick()
  near(s.session.combo.pending, 300 + 187.5, 2)
  assert.equal(s.rider.grinding, false)

  // Squarer approaches keep their flip and land on the trucks.
  const straight = crossing(18)
  straight.rider.x = 0.8
  straight.tick(tap)
  assert.equal(straight.rider.dark, false)
  assert.equal(straight.session.combo.count, 1)
  while (straight.rider.air) straight.tick()
  assert.ok(['50-50', '5-0', 'Nosegrind'].includes(straight.session.pose.name))
})

test('sideways grinds come from real jumps, frontside and backside', () => {
  // Jump at a rail from either side. Distance across decides which part of
  // the board arrives: short of the rail the nose, past it the tail.
  const land = (side, degrees, distance) => {
    const rail = { x: 0, start: -60, end: 60, y: 0.5 }
    const s = scene({ height: () => 0, rails: [rail] }, 8)
    s.rider.x = side * distance
    s.rider.yaw = (-side * degrees * Math.PI) / 180
    s.tick(tap)
    while (s.rider.air) s.tick()
    assert.ok(s.rider.rail)
    return s
  }
  for (const side of [-1, 1]) {
    for (const [degrees, distance, stance] of [
      [10, 0.6, 'straight'],
      [30, 1.0, 'Bluntslide'],
      [30, 1.7, 'Darkslide'],
      [30, 2.3, 'Noseslide'],
      [45, 1.8, 'Bluntslide'],
      [45, 2.9, 'Noseslide'],
    ]) {
      const s = land(side, degrees, distance)
      const { pose } = s.session
      const label = JSON.stringify([side, degrees, distance, pose])
      if (stance === 'straight') assert.ok(['50-50', '5-0', 'Nosegrind'].includes(pose.name), label)
      else {
        assert.equal(pose.name, stance, label)
        // Coming from the left the nose turns right, and the other way round.
        assert.equal(pose.side, side, label)
        const front = side < 0 !== (stance === 'Bluntslide')
        assert.equal(s.session.label, (front ? 'Frontside ' : 'Backside ') + stance, label)
        assert.equal(s.session.combo.last, s.session.label)
        if (stance === 'Noseslide') assert.equal(pose.shift, side, label)
        if (stance === 'Bluntslide') assert.equal(pose.shift, -side, label)
      }
    }
  }
})

test('slide names follow the stance, and both directions repeat as one trick', () => {
  assert.equal(slideName('Noseslide', -1, false), 'Frontside Noseslide')
  assert.equal(slideName('Noseslide', -1, true), 'Backside Noseslide')
  assert.equal(slideName('Bluntslide', 1, false), 'Frontside Bluntslide')
  for (const name of ['50-50', '5-0', 'Nosegrind']) assert.equal(slideName(name, 1, false), name)

  const combo = new Combo()
  combo.hold('Noseslide', 1, 'Frontside Noseslide')
  combo.hold(null)
  combo.hold('Noseslide', 1, 'Backside Noseslide')
  assert.equal(combo.last, 'Backside Noseslide')
  near(combo.pending, 150 + 150 * 0.75)
})

test('raised rails need a jump and cables run at 9 m/s', () => {
  const held = original(course.lineSpawn)
  for (let i = 0; i < 6 / step; i++) {
    held.tick(go)
    assert.equal(held.rider.rail, null)
  }
  const jumped = original(course.lineSpawn)
  let caught = false
  for (let i = 0; i < 6 / step; i++) {
    const charge = jumped.rider.z > 28.5 && jumped.rider.z < 29.8
    jumped.tick({ ...go, crouch: charge, jump: !charge && jumped.wasCharging })
    jumped.wasCharging = charge
    caught ||= !!jumped.rider.rail
  }
  assert.ok(caught)

  const run = original(course.cableSpawn)
  let linked = false,
    pace
  for (let i = 0; i < 8 / step; i++) {
    run.tick(go)
    linked ||= run.linkedCables
    if (run.rider.rail instanceof Cable && run.rider.railAge > 0.4) pace = run.rider.speed
  }
  assert.ok(linked)
  near(pace, 9, 0.3)
  assert.deepEqual(new Set(new Run().cables.map((c) => c.pace)), new Set([12]))
})

test('running out of rail hops a quarter height and pays an ollie', () => {
  const s = scene({ height: () => 0, rails: [{ x: 0, start: -8, end: 1, y: 0.08 }] }, 6)
  while (!s.rider.rail) s.tick()
  while (s.rider.rail) s.tick()
  const from = s.rider.y
  let top = from
  assert.equal(s.session.label, 'Ollie')
  while (s.rider.air) {
    s.tick()
    top = Math.max(top, s.rider.y)
  }
  near(top - from, 0.2, 0.03)
})

test('a second press asks for one late flip without charging a jump', () => {
  const s = scene({ height: (x, z) => (z < -6 ? -6 : 0) }, 8)
  while (!s.rider.air) s.tick()
  while (s.rider.air <= 0.26) s.tick()
  const hold = { ...idle, crouch: true }
  s.tick(hold)
  const name = s.session.label
  assert.match(name, /^Late /)
  near(s.session.combo.pending, flips[name.slice(5)] * 1.5)
  for (let i = 0; i < 8; i++) s.tick(hold)
  assert.equal(s.rider.charge, 0)
  s.tick(tap)
  const { pops } = s.rider
  for (let i = 0; i < 6; i++) s.tick()
  s.tick(hold)
  assert.equal(s.session.combo.count, 1, 'only one flip per flight')
  while (s.rider.air) s.tick()
  for (let i = 0; i < 20; i++) s.tick()
  assert.equal(s.rider.pops, pops, 'the released press never jumps')
})

test('flips speed up for short flights and drop when they cannot fit', () => {
  near(flipRate('Kickflip', 0.545, false), 0.6 / 0.495)
  assert.equal(flipRate('Kickflip', 0.44, false), null)
  assert.equal(flipRate('360 Flip', 0.5, true), null)
  assert.equal(flipRate('Hardflip', 2, true), 1)
  assert.deepEqual(extraTurns('Hardflip', 3), { turns: 0, seconds: 0 })
  assert.equal(extraTurns('Kickflip', 1.2).turns, 1)
  assert.equal(extraTurns('Impossible', 1.8).turns, 4)
  assert.equal(multiple('Kickflip', 3), 'Triple Kickflip')
  assert.equal(multiple('360 Shuv-it', 2), '720 Shuv-it')
  assert.deepEqual([0.4, 0.9, 1.6, 2.1, 5].map(somersaultTurns), [0, 1, 2, 2, 3])
})

test('a jump off a tall drop grabs and backflips until it lands', () => {
  const s = scene({ height: (x, z) => (z < -2 ? 0 : 18) }, 8)
  s.tick(tap)
  while (s.rider.air) s.tick()
  const parts = s.session.combo.last.split(' + ')
  assert.ok(parts[0] in grabs, parts.join())
  assert.equal(parts[1], 'Double Backflip')
  near(s.session.combo.pending, 50 + grabs[parts[0]] + 750 * 2)
  assert.equal(s.session.combo.count, 1, 'one flight is one entry')
})

test('powered rails throw multi-flips when there is room', () => {
  const height = (x, z) => (z < -10 ? -14 : 0)
  const rail = {
    drive: { from: 0, speed: 14, acceleration: 40 },
    points: [
      { x: 0, y: 0.05, z: -1 },
      { x: 0, y: 0.05, z: -3 },
      { x: 0, y: 3, z: -9 },
    ],
  }
  const s = scene({ height, rails: [rail] }, 8)
  let entries = ''
  for (let i = 0; i < 6 / step; i++) {
    s.tick(go)
    if (s.rider.takeoff === 'drive' && s.rider.air) entries = s.session.label
  }
  assert.match(entries, /(Double|Triple|Quadruple|Quintuple|\dx|720|1080|1440|1800)/)
})

test('the rider starts off the board, steps on, stops and jumps in place', () => {
  const run = original()
  const r = run.rider
  assert.equal(r.standing, true)
  advance(run, 60)
  assert.equal(r.speed, 0)
  run.tick(go)
  assert.equal(r.standing, false)
  advance(run, Math.round(0.9 / step) - 1)
  assert.ok(r.speed > 7.5 && r.speed < 8.5, 'run and push: ' + r.speed)
  advance(run, 240, { ...idle, push: -1 })
  assert.equal(r.standing, true)

  const { x, z, yaw } = r
  run.tick({ ...idle, crouch: true })
  assert.equal(r.charge, 0, 'standing jumps do not charge')
  run.tick({ ...tap, turn: 1 })
  assert.ok(r.air)
  while (r.air) run.tick({ ...idle, turn: r.boardSpin < 2.5 ? 1 : 0 })
  near(r.x, x)
  near(r.z, z)
  assert.ok(Math.abs(r.yaw - yaw) > 2.5, 'the rider turns around')
  assert.equal(r.fakie, false)
  advance(run, 80)
  assert.equal(r.standing, true)
  let v = 0
  for (let i = 0; i < 120; i++) v = stepOn(v, i * step, step)
  near(v, 4.68 + 3.447, 0.01)
})

test('a stalled climb rolls back switch and low speed swings to the fall line', () => {
  const height = (x, z) => Math.max(0, -z - 4) * 0.7
  const s = scene({ height }, 7)
  while (!s.rider.fakie) s.tick()
  near(Math.abs(s.rider.yaw), Math.PI, 0.05)
  for (let i = 0; i < 120; i++) s.tick()
  assert.ok(s.rider.speed > 2)

  const side = scene({ height: (x, z) => -z * 0.7 }, 1.5)
  side.rider.yaw = Math.PI / 2 + 0.3
  for (let i = 0; i < 90; i++) side.tick()
  // The measured turn rate, integrated on its own, gives 2.39 radians.
  near(side.rider.yaw, 2.39, 0.08)
})

test('the brake does nothing on a rail and crouching still rolls onto one', () => {
  const ride = (push) => {
    const run = rolling(9, 5, { x: -9, z: 10, yaw: 0 })
    for (let i = 0; i < 200 && !run.rider.rail; i++)
      run.tick({ ...idle, crouch: i < 30, jump: i === 30 })
    assert.ok(run.rider.rail)
    for (let i = 0; i < 60; i++) run.tick({ ...idle, push })
    assert.ok(run.rider.rail)
    return run.rider.speed
  }
  assert.equal(ride(-1), ride(0))

  const flush = rolling(8, 1, { x: -19, z: 53, yaw: 0 })
  for (let i = 0; i < 120 && !flush.rider.rail; i++) flush.tick({ ...idle, crouch: true })
  assert.equal(flush.rider.catchKind, 'roll')
})

test('a coping grind rolls into the bowl by itself below 5 m/s', () => {
  const lip = course.pier.rails.find((r) => r.coping)
  const start = atDistance(lip, 5, 1)
  const ride = (input) => {
    const run = rolling(7, 1, start)
    Object.assign(run.rider, { y: start.y, yaw: start.yaw })
    run.tick(idle)
    assert.equal(run.rider.rail, lip)
    let time = 0
    while (!run.rider.tipping && run.rider.rail) {
      run.tick(input)
      time += step
    }
    assert.ok(run.rider.tipping)
    while (run.rider.rail) run.tick(input)
    assert.ok(!run.rider.air && run.rider.y < start.y - 0.1)
    return time
  }
  // 7 to 5 m/s at 2 m/s². Steering or braking makes no difference.
  near(ride(idle), 1, 0.1)
  assert.equal(ride({ ...idle, turn: 1 }), ride(idle))
  assert.equal(ride({ ...idle, push: -1 }), ride(idle))
})

test('jumps are not steered toward a coping', () => {
  const lip = course.pier.rails.find((r) => r.coping)
  const height = () => 0
  const rail = (coping) => ({
    rails: [
      {
        coping,
        points: [
          { x: 0.5, y: 0.4, z: 20 },
          { x: 0.5, y: 0.4, z: -20 },
        ],
      },
    ],
  })
  assert.ok(lip)
  for (const coping of [false, true]) {
    const s = scene({ height, ...rail(coping) }, 8)
    s.tick(tap)
    assert.equal(!!s.rider.railTarget, !coping)
  }
})

test('a stall off a rail drops back the way the rider came', () => {
  for (const side of [-1, 1]) {
    const points = [
      { x: 0, y: 0.4, z: 20 },
      { x: 0, y: 0.4, z: -20 },
    ]
    const s = scene({ height: () => 0, rails: [{ points }] }, 2.5)
    s.rider.x = side * 0.45
    s.rider.yaw = side * -0.35
    s.tick(tap)
    while (s.rider.air) s.tick()
    assert.ok(s.rider.rail)
    while (s.rider.rail) s.tick()
    while (s.rider.air) s.tick()
    assert.ok(s.rider.x * side > 0.2, `came from ${side}, left to ${s.rider.x}`)
  }
})

test('sliding back down a rail turns a frontside slide backside', () => {
  const points = [
    { x: 0, y: 0.4, z: 0 },
    { x: 0, y: 8.4, z: -20 },
  ]
  const s = scene({ height: () => 0, rails: [{ points }] }, 0)
  s.tick()
  const { rider, session } = s
  // Put the rider on the incline in a slide, as if from a short ollie.
  Object.assign(rider, { z: -5, y: 2.4, speed: 6, vy: -1, air: 0.5, takeoff: 'roll' })
  rider.boardSpin = Math.PI / 2
  for (let i = 0; i < 60 && !rider.rail; i++) s.tick()
  assert.ok(rider.rail)
  const before = session.label
  const { side, shift } = session.pose
  assert.match(before, /^(Front|Back)side /)
  const fakie = rider.fakie
  while (rider.rail && rider.fakie === fakie) s.tick()
  assert.ok(rider.rail, 'turned around on the rail')
  assert.notEqual(session.label, before)
  assert.equal(session.label.replace(/^\w+side/, ''), before.replace(/^\w+side/, ''))
  assert.equal(session.pose.side, side)
  assert.equal(session.pose.shift + shift, 0)
})

test('boost pads work in any direction and throw a higher jump', () => {
  const top = (pad, yaw) => {
    const boosts = pad ? [{ x: 0, z: 0 }] : []
    const s = scene({ height: () => 0, boosts }, 8)
    s.rider.yaw = yaw
    s.tick()
    if (pad) assert.ok(s.rider.speed > 8.3)
    s.tick(tap)
    let y = 0
    while (s.rider.air) {
      s.tick()
      y = Math.max(y, s.rider.y)
    }
    return y
  }
  for (const yaw of [0, 2, Math.PI]) {
    near(top(false, yaw), 0.8, 0.03)
    // 4.5 m/s on top of the 5.88 m/s tap.
    near(top(true, yaw), 10.376 ** 2 / (2 * 21.582), 0.05)
  }
})

test('no kicks in a manual or just after landing', () => {
  const s = scene({ height: () => 0 }, 5)
  for (let i = 0; i < 480; i++) s.tick({ ...go, manual: true })
  assert.ok(s.rider.speed < 3.5)

  const hop = scene({ height: () => 0 }, 5)
  hop.tick(tap)
  while (hop.rider.air) hop.tick(go)
  const landed = hop.rider.speed
  for (let i = 0; i < 29; i++) hop.tick(go)
  assert.ok(hop.rider.speed < landed)
  for (let i = 0; i < 90; i++) hop.tick(go)
  assert.ok(hop.rider.speed > landed + 1)
})

test('riding into a wall turns along it, keeps some pace and ends a manual', () => {
  // Straight into the bridge support, square and at 45 degrees.
  const square = rolling(9, 1, { x: 5.5, z: -8, yaw: 0 })
  let manual = false
  while (!square.rider.bumps) {
    manual = square.tricks.pose.name === 'Manual'
    square.tick({ ...idle, manual: true })
  }
  assert.ok(manual)
  near(square.rider.speed, 4, 0.5)
  near(Math.abs(square.rider.yaw), Math.PI / 2, 0.01)
  advance(square, 60, { ...idle, manual: true })
  assert.notEqual(square.tricks.pose.name, 'Manual')
  assert.ok(Math.abs(square.rider.x - 5.5) > 1, 'rolled clear of the support')
  assert.equal(square.rider.standing, false)

  // Too slow to count as a hit.
  const slow = rolling(1.5, 1, { x: 5.5, z: -11.5, yaw: 0 })
  advance(slow, 120)
  assert.equal(slow.rider.bumps, 0)
})

test('wallplants need a jump off the ground', () => {
  for (const [takeoff, plants] of [
    ['ollie', true],
    ['ramp', true],
    ['rail', false],
    ['vert', false],
  ]) {
    const run = rolling(8, 4, { x: 5.5, z: -11.2, yaw: 0 })
    run.tick(tap)
    run.rider.takeoff = takeoff
    let planted = false
    while (run.rider.air) {
      run.tick(idle)
      planted ||= run.rider.wallTime > 0
    }
    assert.equal(planted, plants, takeoff)
  }
})

test('a wallplant can land on a rail', () => {
  const wall = {
    floor() {},
    cameraFraction: () => 1,
    // One wall across the way at z = -3.
    sweep: (x, y, z, dx, dy, dz) =>
      dz < 0 && z + dz < -2.78
        ? { fraction: Math.max(0, (z + 2.78) / -dz), nx: 0, ny: 0, nz: 1 }
        : undefined,
  }
  const points = [
    { x: 0, y: 0.3, z: -3 },
    { x: 12, y: 0.3, z: 9 },
  ]
  const s = scene({ height: () => 0, surfaces: wall, rails: [{ points }] }, 8)
  s.rider.yaw = Math.PI / 4
  s.rider.x = -2.2
  for (let i = 0; i < 31; i++) s.tick({ ...idle, crouch: true })
  s.tick(tap)
  assert.equal(s.rider.railTarget, undefined)
  let planted = false
  while (s.rider.air) {
    s.tick()
    planted ||= s.rider.wallTime > 0
  }
  assert.ok(planted)
  assert.ok(s.rider.rail)
})

test('falling back onto a steep bank rolls down it', () => {
  const s = scene({ height: (x, z) => Math.max(0, -z - 2) }, 6)
  while (s.rider.y < 0.3) s.tick()
  // The push off the wall cancels this speed, and the board turns in the air.
  s.rider.speed = 4
  s.tick(tap)
  s.rider.boardSpin = 1.9
  while (s.rider.air) s.tick()
  const z = s.rider.z
  for (let i = 0; i < 60; i++) s.tick()
  assert.ok(s.rider.speed > 2 && s.rider.z > z + 0.3)
})

test('keyboard steering takes a tenth of a second to build', () => {
  let turn = 0
  for (let i = 0; i < 3; i++) turn = easeSteer(turn, 1, 1 / 60)
  near(turn, 0.5)
  for (let i = 0; i < 3; i++) turn = easeSteer(turn, 1, 1 / 60)
  near(turn, 1)
  near(easeSteer(turn, 0, 1 / 60), 0.8)
  assert.equal(easeSteer(0.1, 0, 1), 0)
})

test('a wallplant rolls away switch, or turns around with steering', () => {
  for (const turn of [0, 0.2]) {
    const run = rolling(8, 4, { x: 5.5, z: -11.2, yaw: 0 })
    run.tick(tap)
    const jump = run.tricks.combo.pending
    while (run.rider.air && !run.rider.wallTime) run.tick({ ...idle, turn })
    assert.ok(run.rider.wallTime, 'reached the pillar')
    near(run.tricks.combo.pending, jump + 300)
    while (run.rider.air) run.tick(idle)
    assert.equal(run.rider.fakie, !turn)
    assert.match(run.tricks.combo.last, turn ? /Wallplant \+ 180$/ : /Wallplant$/)
  }
})

test('box stances roll half primo and a quarter each casper', () => {
  const seen = { Primo: 0, Casper: 0, 'Nose Casper': 0 }
  for (let seed = 0; seed < 400; seed++) {
    const run = rolling(9, seed, { ...course.boxSpawn, z: 9.5 })
    run.tick(tap)
    assert.ok(run.rider.box)
    seen[run.rider.box.name]++
    if (seed > 3) continue
    while (run.rider.box?.state !== 'slide') run.tick(idle)
    near(run.tricks.combo.pending, 150, 1.1)
    advance(run, 90, { ...idle, turn: 1 })
    assert.match(run.tricks.combo.last, / \+ 180°$/)
  }
  assert.ok(Math.abs(seen.Primo - 200) < 35, JSON.stringify(seen))
  assert.ok(Math.abs(seen.Casper - 100) < 30, JSON.stringify(seen))
})

test('manuals bridge a line but have to be pressed again after a jump', () => {
  const run = rolling(8, 2)
  const hold = { ...idle, manual: true }
  advance(run, Math.round(0.95 / step), hold)
  assert.equal(run.tricks.combo.last, 'Manual')
  run.tick({ ...hold, jump: true })
  while (run.rider.air) run.tick(hold)
  advance(run, 60, hold)
  assert.equal(run.tricks.pose.name, '', 'a carried manual is spent')
  run.tick(idle)
  advance(run, 30, hold)
  assert.equal(run.tricks.pose.name, 'Manual')
})

test('no sun chips, recovery drops the line and a seed replays the same run', () => {
  const run = original({ x: 0, z: 18.5, yaw: 0 }, 9)
  const trace = new Recording(run, 'test')
  for (let i = 0; i < 8 / step; i++)
    trace.tick(run, { turn: 0, push: 1, crouch: i % 200 > 150, jump: i > 0 && i % 200 === 0 })
  assert.equal(run.collected.size, 0)
  assert.ok(run.tricks.combo.pending > 0)
  for (const hz of [30, 90]) {
    const again = replay(trace.tape, hz, 'test')
    assert.equal(again.run.tricks.combo.pending, run.tricks.combo.pending)
    assert.deepEqual(
      again.trace.events.filter((e) => e.event !== 'frame'),
      trace.events,
    )
  }
  run.recover()
  assert.equal(run.tricks.combo.pending, 0)
  assert.equal(run.rider.original && run.rider.standing, true)
})

test('twenty seconds of weaving and charged jumps from every start never gets stuck', () => {
  for (const start of starts) {
    const run = original(start, 5)
    const { rider } = run
    for (let i = 0; i < 20 / step; i++) {
      const beat = i % 240
      run.tick({
        turn: Math.sin(i / 170) * 0.6,
        push: 1,
        crouch: beat >= 170 && beat < 200,
        jump: beat === 200,
      })
    }
    assert.equal(run.rider, rider, JSON.stringify(start))
    assert.ok(run.score + run.tricks.combo.pending > 500)
  }
})

test('the other modes keep their own rules', () => {
  for (const run of [new Run(), new Run(open, true), new Run(open, false, true)]) {
    assert.equal(run.original, undefined)
    assert.equal(run.rider.original, false)
    advance(run, 60, go)
    assert.equal(run.rider.standing, false)
  }
  assert.equal(new Run(open, true, true, true).flow, false, 'original mode has its own rider')
})

test('the grind is settled a quarter second out, and late spinning cannot change it', () => {
  const points = [
    { x: 0, y: 0.4, z: -3 },
    { x: 0, y: 0.4, z: -30 },
  ]
  const ride = (early, late) => {
    const s = scene({ height: () => 0, rails: [{ points }] }, 7, 3)
    s.rider.x = -0.3
    for (let i = 0; i < 20; i++) s.tick({ ...idle, crouch: true })
    s.tick(tap)
    let settled = ''
    for (let i = 0; i < 200 && !s.rider.rail; i++) {
      const left = s.rider.railTarget?.time ?? 9
      s.tick({ ...idle, turn: left < 0.22 ? late : i < 15 ? early : 0 })
      settled ||= s.rider.committed?.stance ?? ''
    }
    assert.ok(s.rider.rail)
    return { settled, label: s.session.label, angle: s.rider.deck.angle }
  }
  for (const early of [-1.2, 0, 1.2]) {
    const calm = ride(early, 0)
    assert.ok(calm.settled)
    for (const late of [-1, 1]) assert.deepEqual(ride(early, late), calm)
    // Square or broadside, exactly.
    near(Math.abs(calm.angle) % (Math.PI / 2), 0, 1e-6)
  }
  assert.notEqual(ride(-1.2, 0).label, ride(0, 0).label, 'spinning earlier still chooses')
})
