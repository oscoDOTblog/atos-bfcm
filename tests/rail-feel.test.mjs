import test from 'node:test'
import assert from 'node:assert/strict'
import { BoxGeometry } from 'three'
import { MeshSurfaces } from '../src/mesh.ts'
import { Rider, step } from '../src/skate.ts'
import { Run } from '../src/run.ts'
import { lineSpawn, rollSpawn, copingSpawn } from '../src/course.ts'
import { findContact, entrySpeed } from '../src/rails.ts'
import { BalanceTap, popSpeed } from '../src/motion.ts'

const idle = { push: 0, turn: 0, jump: false }
const push = { ...idle, push: 1 }
const pop = { ...idle, jump: true }
const course = (y = 0.75, end = 8) => ({
  height: () => 0,
  halfWidth: 50,
  halfLength: 60,
  boosts: [],
  rails: [{ x: 0, y, start: -30, end }],
})
function ride(track, speed = 6, yaw = 0, x = 0) {
  const r = new Rider(track, x, 0)
  r.speed = speed
  r.yaw = yaw
  const tick = (input = idle) => r.tick(track, input, () => {})
  return { r, tick }
}

test('tap pop catches all twenty near-center approaches at four speeds and five angles', () => {
  for (const speed of [2.9, 3.1, 8, 12]) {
    for (const angle of [0, 20, 35, 38, 45]) {
      const yaw = (angle * Math.PI) / 180
      const track = course()
      const { r, tick } = ride(track, speed, yaw, -Math.sin(yaw) * speed * 0.34)
      tick(pop)
      for (let i = 1; i < 100 && !r.rail; i++) tick()
      assert.equal(r.rail, track.rails[0], speed + ' m/s at ' + angle + ' degrees')
      assert.equal(r.railBlend, 0)
      for (let i = 0; i < 31; i++) tick()
      assert.equal(r.railBlend, 1)
      assert.ok(r.rail)
    }
  }
})

test('brief corrections before or after the rail gap catch are safe, sustained steering opts out', () => {
  for (const [start, end, expected] of [
    [0, 0, 59],
    [259, 260, 59],
    [255, 261, 59],
    [239, 261, 0],
    [262, 264, 59],
    [270, 276, 59],
  ]) {
    const run = new Run(lineSpawn, true)
    let ticks = 0
    for (let i = 0; i < 320; i++) {
      run.tick({ ...push, turn: i >= start && i < end ? 1 : 0 })
      if (run.rider.rail) ticks++
    }
    assert.equal(ticks, expected, 'turn on ticks ' + start + ' to ' + end)
  }
})

test('takeoff can clear a taller rail, without pulling the rider onto a high or distant target', () => {
  for (const [y, x, reachable] of [
    [1.16, 0, true],
    [1.5, 0, false],
    [0.75, 1.1, false],
  ]) {
    const { r, tick } = ride(course(y), 6, 0, x)
    tick(pop)
    const launch = r.vy + 21.582 * step
    if (reachable) assert.ok(launch > popSpeed(0, false))
    else assert.ok(Math.abs(launch - popSpeed(0, false)) < 1e-8)
    for (let i = 0; i < 80 && !r.rail; i++) tick()
    assert.equal(!!r.rail, reachable)
  }
})

test('an unplanned descent can land directly on a rail without a target', () => {
  const track = course()
  const { r, tick } = ride(track)
  r.y = 1.9
  r.air = 0.2
  r.vy = -2
  assert.ok(!r.railTarget)
  for (let i = 0; i < 50 && !r.rail; i++) tick()
  assert.equal(r.rail, track.rails[0])
  assert.equal(r.catchKind, 'air')
  assert.ok(r.speed > 6)
})

test('a sideways deck can reach with its tip but cannot snap across a wall or past the rail end', () => {
  const track = course()
  const body = { x: 0.6, y: 0.8, z: 0, yaw: 0, speed: 6, vy: -1 }
  const check = () => findContact(track, body, 'air', null, Math.PI / 2)
  assert.equal(findContact(track, body, 'air', null), undefined)
  assert.ok(check())
  track.surfaces = new MeshSurfaces(new BoxGeometry(0.05, 4, 4).translate(0.3, 2, 0))
  assert.equal(check(), undefined)
  delete track.surfaces
  body.z = -29
  assert.equal(check(), undefined)
})

test('touchdown has extra vertical tolerance but rejects rising boards and buried rails', () => {
  const track = course()
  const body = { x: 0, y: 1, z: 0, yaw: 0, speed: 7, vy: -1 }
  assert.equal(findContact(track, body, 'air', null), undefined)
  assert.ok(findContact(track, body, 'touchdown', null))
  assert.equal(findContact(track, { ...body, vy: 3 }, 'touchdown', null), undefined)
  assert.equal(findContact({ ...track, height: () => 0.8 }, body, 'touchdown', null), undefined)
})

test('landing grace catches raised lines briefly and refuses shallow or late ones', () => {
  for (const [y, end, expected] of [
    [0.19, -4.2, true],
    [0.11, -4.2, false],
    [0.19, -6.3, false],
  ]) {
    const { r, tick } = ride(course(y, end))
    tick(pop)
    while (r.air) tick()
    assert.ok(!r.rail)
    for (let i = 0; i < 60 && !r.rail; i++) tick()
    assert.equal(r.catchKind, expected ? 'grace' : null)
  }
})

test('both practice rails accept grounded entry without a hop', () => {
  for (const [start, kind] of [
    [rollSpawn, 'roll'],
    [copingSpawn, 'coping'],
  ]) {
    const run = new Run(start, true)
    for (let i = 0; i < 240 && !run.rider.rail; i++) {
      run.tick(push)
      assert.equal(run.rider.air, 0)
    }
    assert.equal(run.rider.catchKind, kind)
    assert.equal(run.rider.railBlend, 0)
    for (let i = 0; i < 12; i++) run.tick(push)
    assert.ok(Math.abs(run.rider.railBlend - (kind === 'roll' ? 1 : 0.5)) < 1e-6)
    for (let i = 0; i < 12; i++) run.tick(push)
    assert.ok(Math.abs(run.rider.railBlend - 1) < 1e-6)
    for (let i = 0; i < 6; i++) run.tick(push)
    assert.ok(Math.abs(run.rider.settle(0.25) - (kind === 'roll' ? 1 : 0.5)) < 1e-6)
  }
})

test('braking, low speed and severe misalignment suppress a roll-on', () => {
  for (const [speed, yaw, input] of [
    [6, 0, { ...idle, push: -1 }],
    [4.4, 0, idle],
    [7, 0.8, idle],
  ]) {
    const { r, tick } = ride(course(0.08), speed, yaw)
    tick(input)
    assert.ok(!r.rail)
  }
})

test('a neutral hop reconnects with a speed bonus, a side pop clears the original line', () => {
  for (const side of [false, true]) {
    const track = course()
    const { r, tick } = ride(track, 8)
    r.rail = track.rails[0]
    r.y = 0.75
    tick({ ...pop, turn: side ? 1 : 0 })
    assert.ok(!r.rail)
    for (let i = 0; i < 28; i++) {
      tick()
      assert.ok(!r.rail)
    }
    for (let i = 0; i < 60 && !r.rail; i++) tick()
    if (side) {
      assert.ok(!r.rail)
      assert.ok(r.x > 1)
    } else {
      assert.equal(r.rail, track.rails[0])
      assert.ok(r.speed > 8)
    }
  }
})

test('hop bonus respects the 12 m/s limit without clipping faster entries', () => {
  const pose = { yaw: 0, pitch: 0, y: 0.75 }
  const speed = (v, charge) =>
    entrySpeed({ ...pose, x: 0, z: 0, speed: v, vy: -6 }, pose, 6, {
      rail: course().rails[0],
      speed: v,
      height: 0.75,
      charge,
    })
  assert.ok(speed(8, 1) > speed(8, 0))
  assert.equal(speed(11.9, 1), 12)
  assert.equal(speed(15, 1), 15)
})

test('a pad accelerates the forward component only and rejects an approach from behind', () => {
  const track = { ...course(), rails: [], boosts: [{ x: 0, z: 0 }] }
  for (const yaw of [Math.PI / 6, Math.PI / 3, Math.PI]) {
    const { r, tick } = ride(track, 8, yaw)
    tick()
    const before = 8 - 0.42 * step
    assert.ok(Math.abs(r.speed * Math.sin(r.yaw) - before * Math.sin(yaw)) < 1e-7)
    assert.ok(
      Math.abs(
        r.speed * Math.cos(r.yaw) - before * Math.cos(yaw) - (yaw < Math.PI / 4 ? 60 * step : 0),
      ) < 1e-7,
    )
  }
})

test('a double press within 175 ms requests balance, a third tap or stale first tap does not', () => {
  const tap = new BalanceTap()
  tap.press(0)
  assert.ok(!tap.held)
  tap.press(0.175)
  assert.ok(tap.held)
  tap.press(0.25)
  assert.ok(!tap.held)
  tap.reset()
  tap.press(0.35)
  tap.press(0.53)
  assert.ok(!tap.held)
})

test('one touch push cruises, braking sets a slower pace, and stopping cancels cruise', () => {
  const track = { ...course(), rails: [], halfLength: 500 }
  const { r, tick } = ride(track, 0)
  tick({ ...push, cruise: true })
  const rideOn = { ...idle, cruise: true }
  const brake = { ...rideOn, push: -1 }
  for (let i = 0; i < 600; i++) tick(rideOn)
  assert.ok(r.speed >= 11.5 && r.speed <= 12)
  for (let i = 0; i < 40; i++) tick(brake)
  const slower = r.speed
  assert.ok(slower < 8 && slower > 6)
  for (let i = 0; i < 200; i++) tick(rideOn)
  assert.equal(r.speed, slower)
  for (let i = 0; i < 100; i++) tick(brake)
  for (let i = 0; i < 200; i++) tick(rideOn)
  assert.equal(r.speed, 0)
})

test('a sideways landing scrubs speed, then the board aligns over 120 ms', () => {
  const { r, tick } = ride({ ...course(), rails: [] }, 8)
  tick(pop)
  for (let i = 0; i < 24; i++) tick({ ...idle, spin: true })
  while (r.air) tick()
  assert.ok(r.speed < 7 && r.speed > 6.7)
  assert.ok(Math.abs(r.landingTwist) > 1.3)
  for (let i = 0; i < 15; i++) tick()
  assert.ok(Math.abs(r.landingTwist) < 1e-8)
})

test('a held manual picks the matching truck on a rail and keeps it after release', () => {
  for (const [key, name] of [
    ['manual', '5-0'],
    ['noseManual', 'Nosegrind'],
  ]) {
    const run = new Run(rollSpawn, true)
    for (let i = 0; i < 220 && !run.rider.rail; i++) run.tick({ ...push, [key]: true })
    run.tick(idle)
    assert.equal(run.tricks.combo.held, name)
    assert.ok(run.rider.grinding)
  }
})

test('a brief choice in the last quarter second counts only after the rail is caught', () => {
  const run = new Run(lineSpawn, true)
  for (let i = 0; i < 250; i++) run.tick(push)
  assert.ok(run.rider.railTarget.time <= 0.25)
  run.tick({ ...push, flip: true })
  assert.equal(run.tricks.combo.held, null)
  for (let i = 0; i < 20; i++) run.tick(push)
  assert.equal(run.tricks.combo.held, 'Darkslide')
})
