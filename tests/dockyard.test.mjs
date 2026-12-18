import test from 'node:test'
import assert from 'node:assert/strict'
import { Run } from '../src/run.ts'
import { Rider, beltSpeed, step } from '../src/skate.ts'
import { OriginalSession } from '../src/original.ts'
import { Wall, eulerOf, spineWalls, wallHit } from '../src/vert.ts'
import { dockStarts, dockyard, tower } from '../src/dockyard.ts'
import { Ball, Challenges, Trial, challenges, gateRun, pointsRun } from '../src/goals.ts'
import { Flick, readPad } from '../src/input.ts'
import { gravity, popSpeed } from '../src/motion.ts'

const idle = { turn: 0, push: 0, jump: false }
const go = { ...idle, push: 1 }
const tap = { ...idle, jump: true }
const near = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) <= e, `${a} differs from ${b}`)
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a))
const deg = Math.PI / 180
const quarter = {
  x: -20,
  z: -6,
  yaw: 0,
  length: 40,
  radius: 3.2,
  sweep: Math.PI / 2,
  rise: 0.5,
}
function scene(track, speed, seed = 1) {
  const full = {
    halfWidth: 500,
    halfLength: 500,
    rails: [],
    boosts: [],
    height: () => 0,
    ...track,
  }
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
const dock = (start, seed = 1) => new Run(dockStarts[start], false, false, true, seed, 'dockyard')
// Ride with a plan until it says stop.
function drive(run, seconds, plan) {
  for (let i = 0; i < seconds / step; i++) {
    const input = plan(run.rider, i * step)
    if (!input) return
    run.tick({ ...go, ...input })
  }
}
// Jump once when the rider crosses a line, holding the crouch on the way in.
function jumpAt(crossed, crouching = () => false) {
  let done = false
  return (r) => {
    const jump = !done && !r.air && crossed(r)
    done ||= jump
    return { jump, crouch: !done && crouching(r) }
  }
}
const steer = (r, x, z) =>
  Math.max(-1, Math.min(1, 2.2 * wrap(Math.atan2(x - r.x, r.z - z) - r.yaw)))

test('a curved wall maps onto its flat sheet and back', () => {
  // Straight, and rounded both ways round a corner.
  for (const turn of [0, Math.PI / 2, -Math.PI / 3]) {
    const wall = new Wall({ ...quarter, x: 3, z: 4, yaw: 0.7, sweep: 2, turn })
    for (const t of [0, 2, wall.shape.length])
      for (let s = 0.05; s < wall.reach; s += 0.1) {
        const n = wall.normal(s, t),
          p = wall.point(s, t)
        const l = wall.local({ x: p.x + n.x * 0.2, y: p.y + n.y * 0.2, z: p.z + n.z * 0.2 })
        const at = wall.nearest(l.d, l.h)
        near(at.s, s, 1e-9)
        near(at.gap, 0.2, 1e-9)
        near(l.t, t, 1e-9)
      }
  }
  // A straight drop onto the curve lands on it. The far side of a lip does not.
  const [front, back] = spineWalls(quarter)
  const x = 0,
    z = -8
  const hit = wallHit([front, back], { x, y: 2, z }, { x, y: 0.1, z })
  assert.equal(hit.wall, front)
  const p = front.point(hit.s, hit.t)
  near(p.x, x, 1e-9)
  near(p.z, z, 0.05)
  assert.equal(wallHit([front, back], { x, y: 3.6, z: -9.2 }, { x, y: 3.6, z: -9.21 }), undefined)
})

test('straight up a vertical wall comes straight back down it, riding forward', () => {
  const wall = new Wall(quarter)
  const { rider: r, tick } = scene({ walls: [wall] }, 13)
  while (!r.air) tick()
  assert.equal(r.takeoff, 'vert')
  const speed = r.vy
  assert.ok(speed > 9)
  const pose = eulerOf(r.board)
  near(pose.pitch, Math.PI / 2, 0.05)
  let top = 0,
    air = 0
  while (r.air) {
    tick()
    top = Math.max(top, r.y)
    air = Math.max(air, r.air)
  }
  // 1.2 degrees off the wall and nothing else.
  near(top, wall.lip.h + speed ** 2 / (2 * gravity), 0.1)
  assert.ok(air > 0.8)
  assert.equal(r.wall.on, wall)
  near(Math.abs(wrap(r.wall.phi)), Math.PI, 0.05)
  assert.equal(r.fakie, false, 'the half turn on the way down is automatic')
  while (r.wall) tick()
  assert.ok(r.speed > 11 && r.y === 0)
})

test('steep climbs cost half, and coming down pumps speed up to a limit', () => {
  const wall = new Wall(quarter)
  const { rider: r, tick } = scene({ walls: [wall] }, 7)
  while (!r.wall) tick()
  const before = r.speed
  while (r.wall && !r.fakie) tick()
  const top = r.y
  // Energy alone would stop at v² / 2g. Friction takes a little.
  const plain = before ** 2 / (2 * 13.734)
  assert.ok(top > plain * 1.2 && top < plain * 2, `${top} against ${plain}`)
  while (r.wall) tick()
  assert.ok(r.speed > before && r.speed < 11.25)
  assert.equal(r.fakie, true)
  const quick = scene({ walls: [wall] }, 13)
  while (!quick.rider.wall) quick.tick()
  const fast = quick.rider.speed
  while (quick.rider.wall || quick.rider.air) quick.tick()
  assert.ok(quick.rider.speed < fast + 0.8)
})

test('vertical jumps push up more than out and throw multi-flips and backflips', () => {
  const wall = new Wall(quarter)
  const seen = new Set()
  for (let seed = 1; seed <= 60; seed++) {
    const { rider: r, session, tick } = scene({ walls: [wall] }, 14.5, seed)
    const plan = jumpAt(
      (r) => r.wall && r.wall.s > 4.6,
      () => true,
    )
    let last = ''
    for (let i = 0; i < 600 && !(last && !r.air); i++) {
      tick({ ...idle, ...plan(r) })
      if (r.air) last = session.label
    }
    for (const part of last.split(' + ')) seen.add(part.replace(/^Late /, ''))
    assert.equal(r.wall?.on, wall, 'comes back to the wall')
  }
  for (const name of ['Triple Kickflip', 'Quadruple Impossible', 'Triple 360 Flip', 'Backflip'])
    assert.ok(seen.has(name), `${name} in ${[...seen]}`)
})

test('square onto a spine goes over it, and frontflips', () => {
  const [front, back] = spineWalls(quarter)
  let flips = 0
  for (let seed = 1; seed <= 40; seed++) {
    const { rider: r, session, tick } = scene({ walls: [front, back] }, 14.5, seed)
    const plan = jumpAt(
      (r) => r.wall && r.wall.s > 4.6,
      () => true,
    )
    while (r.wall?.on !== back) {
      tick({ ...idle, ...plan(r) })
      if (session.label.includes('Frontflip')) flips = Math.max(flips, seed)
    }
    assert.equal(r.takeoff, 'spine')
    assert.ok(front.lip.h - r.y >= 0.25)
    while (r.wall) tick()
    assert.ok(r.z < back.shape.z + 0.2 && r.speed > 10)
  }
  assert.ok(flips)
  // Too far off square stays on the same side.
  const { rider: r, tick } = scene({ walls: [front, back] }, 14)
  r.x = -18
  r.yaw = 0.9
  while (!r.air) tick()
  while (r.air) tick()
  assert.equal(r.wall?.on, front)
})

test('speed holds the rider on past vertical, and losing it drops them', () => {
  const wave = new Wall({ ...quarter, radius: 4.2, sweep: 115 * deg, rise: 0 })
  const ride = (speed) => {
    const { rider: r, tick } = scene({ walls: [wave] }, speed)
    let steepest = 0
    while (!r.wall) tick()
    while (r.wall && !r.air) {
      tick()
      if (r.wall) steepest = Math.max(steepest, wave.slope(r.wall.s))
    }
    while (r.air) tick()
    for (let i = 0; i < 60; i++) tick()
    assert.ok(Number.isFinite(r.x + r.y + r.z) && r.y < 6)
    return steepest / deg
  }
  assert.ok(ride(7) < 90)
  assert.ok(ride(14) > 112)
})

test('a slow coping grind on a vertical lip rolls in down the wall', () => {
  const run = dock('pipe')
  const { rider: r } = run
  const rail = dockyard.rails.find((x) => x.coping)
  const [a] = rail.points
  r.standing = false
  Object.assign(r, { x: a.x, y: a.y, z: a.z - 2, yaw: 0, speed: 6.5 })
  // Drop onto the lip from just above.
  Object.assign(r, { y: a.y + 0.3, air: 0.3, vy: -1 })
  while (r.air) run.tick(idle)
  assert.equal(r.rail?.coping, true)
  while (r.rail) run.tick(idle)
  assert.ok(r.wall, 'on the wall')
  assert.ok(Math.cos(r.wall.phi) < 0, 'heading down')
  while (r.wall) run.tick(idle)
  assert.ok(r.speed > 6)
})

test('low gravity halves the pull but not the jump', () => {
  const height = (light) => {
    const { rider: r, tick } = scene({ light: () => light }, 5)
    tick(tap)
    let top = 0
    while (r.air) {
      tick()
      top = Math.max(top, r.y)
    }
    return top
  }
  near(height(false), 0.8, 0.03)
  near(height(true), popSpeed(0, false) ** 2 / gravity, 0.05)
})

test('fans carry a rolling rider several metres up', () => {
  const fans = [{ x: 0, y: 0, z: -6, radius: 1.5 }]
  const { rider: r, tick } = scene({ fans }, 8)
  let top = 0
  for (let i = 0; i < 360; i++) {
    tick()
    top = Math.max(top, r.y)
  }
  assert.equal(r.lifts, 1)
  assert.ok(top > 6 && top < 11, `rose ${top}`)
  assert.equal(r.air, 0)
  const past = scene({ fans: [{ ...fans[0], x: 3 }] }, 8)
  for (let i = 0; i < 200; i++) past.tick()
  assert.equal(past.rider.lifts, 0)
})

test('belts carry a standing rider at 2.25 m/s and leave them rolling', () => {
  const belts = [{ x: 0, z: -10, yaw: 0, halfWidth: 1.5, halfLength: 11, low: 0, high: 0 }]
  const { rider: r, tick } = scene({ belts }, 0)
  r.standing = true
  for (let i = 0; i < 120; i++) tick()
  const from = r.z
  for (let i = 0; i < 120; i++) tick()
  near(from - r.z, beltSpeed, 0.01)
  while (r.z > -21) tick()
  tick()
  tick()
  near(r.speed, beltSpeed, 0.1)
})

test('an aimed pad reaches its target at full speed and falls short when slow', () => {
  const throwFrom = (speed) => {
    const run = new Run({ x: -3, z: -18, yaw: Math.PI / 2 }, false, false, true, 1, 'dockyard')
    const { rider: r } = run
    r.standing = false
    r.speed = speed
    // Skip the boost pad in front of the ramp.
    r.x = 0.8
    while (!r.launched) run.tick(idle)
    const tricks = new Set()
    while (r.air) {
      run.tick(idle)
      if (run.original.label) tricks.add(run.original.label)
    }
    return { r, tricks }
  }
  const full = throwFrom(12.5)
  near(full.r.y, tower.top, 0.01)
  near(full.r.x, 34, 1.5)
  assert.ok([...full.tricks].some((t) => t.includes('Method + Judo')))
  const slow = throwFrom(7)
  assert.ok(slow.r.y < 1)
})

test('the crane rail speeds up along its arm and throws a multi-flip', () => {
  const run = dock('crane', 3)
  let name = '',
    fastest = 0
  drive(run, 8, (r) => {
    if (r.rail) fastest = Math.max(fastest, r.speed)
    if (r.takeoff === 'drive' && r.air) name = run.original.label
    return name && !r.air ? null : {}
  })
  near(fastest, 20, 0.1)
  assert.match(name, /^(Double|Triple|Quadruple|Quintuple|720|1080|1440)/)
  assert.equal(run.goals.have.craneArm, 1)
})

test('jumps turn up to 10 degrees to land on a slope, unless a slide box is below', () => {
  // A bank to the right of the straight line.
  const bank = { height: (x) => Math.max(0, x - 0.4) * 0.6 }
  const { rider: r, tick } = scene(bank, 8)
  tick(tap)
  near(r.yaw, 10 * deg, 0.01)
  const flat = scene({}, 8)
  flat.tick(tap)
  assert.equal(flat.rider.yaw, 0)
  // Jumping straight at the bridge support still plants on it.
  const pier = new Run({ x: 5.5, z: -11.2, yaw: 0 }, false, false, true, 4)
  pier.rider.standing = false
  pier.rider.speed = 8
  pier.tick(tap)
  assert.equal(pier.rider.yaw, 0)
  const run = dock('bump')
  drive(run, 6, (r) => (r.z < 43 && !r.air ? null : {}))
  run.tick({ ...go, ...tap })
  near(run.rider.yaw, 0, 1e-9)
})

test('low kickers throw straight up and shallow crests are soaked up', () => {
  const ramp = (top, after) => ({
    height: (x, z) => {
      const d = -z - 2
      if (d < 0) return 0
      return d < 3 ? (d / 3) * top : after
    },
  })
  const leave = (track) => {
    const { rider: r, tick } = scene(track, 9)
    while (!r.air) tick()
    return r.vy
  }
  // Same 22 degree slope. One drops away, the other levels out.
  const kicked = leave(ramp(1.2, 0)),
    soaked = leave(ramp(1.2, 1.2))
  assert.ok(kicked > 2.5, `${kicked}`)
  assert.ok(soaked < kicked * 0.4, `${soaked}`)
})

test('every challenge can be finished', () => {
  const finish = (id, run) => {
    const { of } = challenges.find((c) => c.id === id)
    assert.equal(run.goals.have[id], of, id)
    assert.ok(run.goals.fresh.includes(id))
  }
  let run = dock('flags')
  let plan = jumpAt(
    (r) => r.z < 56.5,
    (r) => r.z < 61,
  )
  drive(run, 14, (r) => plan(r))
  finish('flagRun', run)

  run = dock('globe')
  drive(run, 5, () => ({}))
  finish('globeArc', run)

  run = dock('bump')
  plan = jumpAt((r) => r.z < 43)
  drive(run, 12, (r) => ({
    push: r.z < 58 ? 0 : 1,
    turn: r.box?.state === 'slide' ? 1 : 0,
    ...plan(r),
    crouch: r.z < 58 && !r.box && !r.air && r.z > 43,
  }))
  finish('casperSpin', run)

  run = dock('tower')
  plan = jumpAt(
    (r) => r.z > tower.south - 1.2,
    (r) => r.z > -14,
  )
  drive(run, 6, (r) => plan(r))
  finish('doubleBackflip', run)

  run = new Run({ x: -13.5, z: 34, yaw: 0 }, false, false, true, 1, 'dockyard')
  plan = jumpAt((r) => r.z < 13.5)
  drive(run, 7, (r) => ({
    push: r.z > 20 ? 1 : 0,
    noseManual: r.z < 20 && !r.air && r.z > 13,
    ...plan(r),
  }))
  finish('noseManualGrind', run)

  run = dock('pipe')
  drive(run, 12, (r) => {
    let turn = 0
    if (r.wall) turn = r.wall.s > 0.6 ? (1.3 - r.wall.phi) * 3 : 0
    else if (!r.rail && !r.air && r.z < 44) turn = wrap(-0.6 - r.yaw) * 4
    return { turn: Math.max(-1, Math.min(1, turn)) }
  })
  finish('copingGrind', run)

  run = dock('ball')
  drive(run, 6, (r) => ({ push: r.z < 56 ? 1 : -1 }))
  finish('ballGoal', run)
})

test('challenges keep their best and a broken string starts the flags again', () => {
  const run = dock('flags')
  const goals = new Challenges({ flagRun: 3 })
  const frame = (rail, air = 0) => ({
    rider: { ...run.rider, rail, air, pops: 0 },
    session: run.original,
    goals: 0,
    onDrop: false,
  })
  const [a, b] = run.cables
  goals.tick(frame(a))
  goals.tick(frame(null, 0.2))
  goals.tick(frame(b))
  assert.equal(goals.have.flagRun, 3)
  goals.tick(frame(null))
  for (const c of run.cables.slice(0, 4)) goals.tick(frame(c))
  assert.equal(goals.have.flagRun, 4)
  assert.equal(goals.done, 0)
})

test('the gate run counts down, times each leg and can be finished', () => {
  const run = new Run(gateRun.start, false, false, true, 1, 'dockyard')
  const trial = (run.trial = new Trial(gateRun, null))
  assert.equal(gateRun.gates.length, 13)
  const counts = []
  while (trial.held) {
    if (trial.count && counts.at(-1) !== trial.count) counts.push(trial.count)
    run.tick(go)
    if (trial.held) assert.equal(run.rider.speed, 0)
  }
  assert.deepEqual(counts, [3, 2, 1])
  for (let i = 0; i < 100 / step && !trial.over; i++) {
    const r = run.rider,
      g = gateRun.gates[trial.next]
    const turn = r.air ? 0 : steer(r, g.x, g.z)
    const push = r.speed > 13 ? 0 : Math.abs(turn) >= 1 && r.speed > 6 ? -1 : 1
    run.tick({ ...idle, push, turn })
  }
  assert.equal(trial.phase, 'done')
  assert.ok(trial.newBest && trial.best === trial.total && trial.total < 60)
  for (let i = 0; i < 4 / step; i++) run.tick(idle)
  assert.equal(run.trial, undefined, 'the park opens up again')
  // Missing a gate ends it.
  const late = new Trial(gateRun, 40)
  for (let i = 0; i < 17 / step; i++) late.tick(step, { x: 0, y: 0, z: 0 }, 0)
  assert.equal(late.phase, 'failed')
  assert.equal(late.best, 40)
})

test('a points run counts the open line, needs 10,000 and then your own best', () => {
  const play = (best, points) => {
    const t = new Trial(pointsRun, best)
    const p = { x: 0, y: 0, z: 0 }
    while (t.held) t.tick(step, p, 500)
    while (!t.over) t.tick(step, p, 500 + points)
    near(t.total, 60, 0.02)
    return [t.phase, t.points, t.best]
  }
  assert.deepEqual(play(null, 9000), ['failed', 9000, 9000])
  assert.deepEqual(play(9000, 10000), ['done', 10000, 10000])
  assert.deepEqual(play(12000, 11000), ['failed', 11000, 12000])
  // Time up banks whatever is still open.
  const run = new Run(pointsRun.start, false, false, true, 1, 'dockyard')
  run.trial = new Trial(pointsRun, null)
  while (run.trial.held) run.tick(idle)
  run.trial.left = 0.5
  run.original.combo.add('Kickflip', 200)
  for (let i = 0; i < 70; i++) run.tick(idle)
  assert.equal(run.score, 200)
  assert.equal(run.original.combo.pending, 0)
})

test('the ball only scores through the front of the goal', () => {
  const mouth = { x: 0, z: 10, width: 6, height: 2.6 }
  const far = { x: 99, y: 0, z: 99, speed: 0, yaw: 0 }
  const shoot = (x, z, vz) => {
    const ball = new Ball({ x, z }, mouth)
    ball.vz = vz
    for (let i = 0; i < 2 / step; i++) ball.tick(step, far, 40, 40)
    return ball.goals
  }
  assert.equal(shoot(0, 4, 8), 1)
  assert.equal(shoot(5, 4, 8), 0)
  assert.equal(shoot(0, 16, -8), 0)
})

test('flicking up jumps at once and letting go jumps too', () => {
  const f = new Flick()
  f.down(1, 300, 500, 0)
  assert.ok(f.crouch)
  for (let t = 16; t < 900; t += 16) f.rest(t)
  assert.equal(f.move(1, 301, 480, 910), false, 'too short')
  assert.equal(f.move(1, 303, 462, 930), true)
  assert.equal(f.crouch, false)
  assert.equal(f.up(1), false, 'already jumped')
  f.down(2, 300, 500, 0)
  assert.equal(f.move(2, 360, 465, 60), false, 'more sideways than up')
  assert.equal(f.move(3, 300, 400, 70), false, 'another finger')
  assert.equal(f.up(2), true)
  // A flick delivered late still counts by when it happened.
  f.down(5, 300, 500, 0)
  for (let t = 80; t <= 960; t += 80) f.rest(t)
  assert.equal(f.move(5, 300, 440, 800), true)
  f.up(5)
  // A slow drag is not a flick.
  f.down(4, 300, 500, 0)
  for (let t = 20; t <= 600; t += 20) assert.equal(f.move(4, 300, 500 - t / 10, t), false)
})

test('a gamepad steers, pushes, brakes and jumps', () => {
  const pad = (axes, ...down) => ({
    axes,
    buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: down.includes(i) })),
  })
  assert.equal(readPad(pad([0.1, 0])).turn, 0)
  assert.equal(readPad(pad([0.6, 0])).turn, 0.6)
  assert.equal(readPad(pad([0.6, 0], 14)).turn, -1)
  const up = readPad(pad([0, -0.6]))
  assert.ok(up.up && !up.down)
  assert.ok(readPad(pad([0, -0.4]), up).up, 'easier to keep than to start')
  assert.ok(!readPad(pad([0, -0.4])).up)
  for (const b of [0, 1, 2, 4, 5, 6, 7]) assert.ok(readPad(pad([0, 0], b)).jump)
  assert.ok(readPad(pad([0, 0], 3)).reset && !readPad(pad([0, 0], 3)).jump)
})

test('ten minutes of random riding never jams, and the pier is unchanged', () => {
  let seed = 7
  const random = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32
  for (const name of Object.keys(dockStarts)) {
    const run = dock(name, seed)
    const { rider } = run
    let turn = 0,
      wait = 40,
      hold = 0
    for (let i = 0; i < 55 / step; i++) {
      if (i % 36 === 0) turn = random() < 0.5 ? 0 : random() * 2 - 1
      if (wait > 0) wait--
      else if (!hold) hold = 1 + Math.floor(random() * 70)
      const jump = hold === 1
      if (hold && !--hold) wait = 20 + Math.floor(random() * 150)
      run.tick({ turn, push: 1, crouch: hold > 0, jump })
      assert.ok(rider.air < 4, `${name} hangs in the air`)
    }
    assert.equal(run.rider, rider, name)
  }
  const pier = new Run(undefined, false, false, true)
  assert.equal(pier.course.walls, undefined)
  assert.equal(pier.goals, undefined)
})

test('a rounded corner carries a rider round from one wall into the next', async () => {
  const { wave, curl } = await import('../src/dockyard.ts')
  // Ride the wave west along its face and on round the corner.
  const { rider, tick } = scene({ walls: [wave, curl] }, 12)
  Object.assign(rider, { x: -6, z: -49.5, yaw: -1 })
  const seen = new Set()
  let airs = 0
  for (let i = 0; i < 600; i++) {
    const was = rider.air
    tick()
    if (rider.wall) seen.add(rider.wall.on)
    if (!was && rider.air) airs++
    assert.ok(!rider.bail)
  }
  assert.ok(seen.has(wave) && seen.has(curl), 'rides both walls')
  // It used to slip off past vertical and be caught again on the spot.
  assert.ok(airs <= 3, `${airs} airs`)
  // Straight up the half-pipe's rounded corner comes straight back down onto it.
  const { nook } = await import('../src/dockyard.ts')
  for (const a of [0.3, 0.8, 1.3]) {
    const run = scene(dockyard, 12)
    Object.assign(run.rider, { x: -30 - Math.cos(a), z: -22 - Math.sin(a), yaw: -Math.PI / 2 + a })
    let from
    for (let i = 0; i < 400 && !run.rider.air; i++) {
      from = run.rider.wall?.on
      run.tick()
    }
    assert.equal(run.rider.takeoff, 'vert')
    assert.equal(from, nook)
    for (let i = 0; i < 400 && run.rider.air; i++) run.tick()
    assert.ok(run.rider.wall && !run.rider.bail, 'lands back on the corner')
  }
})

test('a vertical air headed onto the deck past a wall end bends back toward the bowl', () => {
  const wall = new Wall(quarter)
  // Deck behind the wall and alongside its far end, at the lip's height.
  const height = (x, z) => (z < -9.25 || (x > 20.05 && z < -6) ? wall.lip.h : 0)
  const fly = (x) => {
    const { rider, tick } = scene({ walls: [wall], height }, 13)
    Object.assign(rider, { x, yaw: 0.5 })
    while (!rider.air) tick()
    const start = rider.air,
      { airCurve, airPull, landingIn } = rider
    let air = start
    while (rider.air) ((air = rider.air), tick())
    return { bent: !!airCurve || !!airPull, landingIn, air: air - start, rider }
  }
  // Mid-wall, the plain flight already comes back down onto the wall.
  const middle = fly(0)
  assert.ok(!middle.bent && middle.rider.wall)
  // Near the end it would come down on the deck at the lip's height.
  const end = fly(11)
  assert.ok(end.bent)
  near(end.air, end.landingIn, 0.03)
  assert.ok(!end.rider.bail)
})
