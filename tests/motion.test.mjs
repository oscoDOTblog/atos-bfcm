import test from 'node:test'
import assert from 'node:assert/strict'
import ref from '../docs/BFCM-tuning.json' with { type: 'json' }
import { carveRate, coast, popSpeed, tuck } from '../src/motion.ts'
import { Rider, step } from '../src/skate.ts'
import { Run } from '../src/run.ts'

const flat = { height: () => 0, halfWidth: 100, halfLength: 500, boosts: [], rails: [] }
const idle = { turn: 0, push: 0, jump: false }
const hold = { ...idle, crouch: true }
const release = { ...idle, jump: true }
const noop = () => {}
function advance(r, track, ticks, controls = idle) {
  for (let i = 0; i < ticks; i++) r.tick(track, controls, noop)
}
function close(actual, expected, tolerance = 1e-8) {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} differs from ${expected}`)
}

test('scalar model matches the 50 Hz coast, brake and tuck measurements', () => {
  const dt = ref.simulation.stepSeconds
  const expected = ref.tests.flatSpeedFrom12AfterOneStep
  const low = (v) => tuck(coast(v, dt, false, 1, 0), dt)
  close(coast(12, dt, false, 0, 0), expected.coast)
  close(coast(12, dt, true, 0, 0), expected.brake)
  close(low(12), expected.fullCrouchAfterDelay)
  let v = 12
  for (let i = 0; i < 500; i++) v = low(v)
  close(v, ref.tests.flatFullCrouchFrom12After500Steps)
})

test('120 Hz releases match the ideal tap, partial, full and rail apexes', () => {
  for (const sample of ref.tests.idealVerticalOnly) {
    const rail = sample.state === 'Grinding'
    close(popSpeed(sample.heldSeconds, rail), sample.verticalSpeed)
    const r = new Rider(flat, 0, 0)
    if (rail) {
      r.rail = { start: -80, end: 10, x: 0, y: 0.8 }
      r.y = r.rail.y
      r.speed = 10
    }
    advance(r, flat, Math.round(sample.heldSeconds / step), hold)
    const start = r.y
    advance(r, flat, 1, release)
    while (r.vy > 0) advance(r, flat, 1)
    close(r.y - start, sample.idealRise, 0.001)
  }
})

test('taps give a complete stroke, held input repeats and braking cancels a stroke', () => {
  const r = new Rider(flat, 0, 0)
  const push = { ...idle, push: 1 }
  advance(r, flat, 1, push)
  advance(r, flat, 40)
  assert.ok(r.speed > 2.5)
  advance(r, flat, 600, push)
  assert.ok(r.speed > 9 && r.speed <= 12)
  advance(r, flat, 200, { ...idle, push: -1 })
  assert.equal(r.speed, 0)
  advance(r, flat, 120, hold)
  assert.equal(r.speed, 0)
})

test('a crouch builds speed after the delay and carve tightens with sustained input', () => {
  const r = new Rider(flat, 0, 0)
  r.speed = 10
  advance(r, flat, 28, hold)
  assert.ok(r.speed < 10)
  advance(r, flat, 180, hold)
  assert.ok(r.speed > 14 && r.speed < 15.5)
  close(r.charge, 1)
  close(carveRate(12, 0, 0), 13 / 12)
  close(carveRate(12, 1, 1), (13 / 12) * 1.5 * 1.25)
  assert.ok(carveRate(20, 0, 0) < carveRate(8, 0, 0))
  r.cancelJump()
  advance(r, flat, 1)
  assert.equal(r.charge, 0)
  assert.equal(r.air, 0)
})

test('edge grace accepts a late release once, then expires', () => {
  const drop = { ...flat, height: (_, z) => (z >= 0 ? 4 : 0) }
  for (const delay of [0.2, 0.3]) {
    const r = new Rider(drop, 0, 0)
    r.speed = 8
    advance(r, drop, 1)
    advance(r, drop, Math.round(delay / step))
    assert.ok(r.vy < 0)
    advance(r, drop, 1, release)
    assert.equal(r.vy > 0, delay < ref.jump.edgeGrace)
    const before = r.vy
    advance(r, drop, 1, release)
    assert.ok(r.vy < before)
  }
})

test('a request just before touchdown survives, a stale request does not', () => {
  for (const delay of [0.35, 0.5]) {
    const r = new Rider(flat, 0, 0)
    advance(r, flat, 1, release)
    advance(r, flat, Math.round(delay / step))
    advance(r, flat, 1, release)
    advance(r, flat, Math.round((0.6 - delay) / step))
    assert.equal(r.air > 0, delay === 0.5)
  }
})

test('rail planning rejects short runout, excessive offset and an obstructed approach', () => {
  const rail = { x: 0.9, y: 0.75, start: -18, end: -1 }
  const cases = [
    { ...flat, rails: [{ ...rail, start: -4 }] },
    { ...flat, rails: [{ ...rail, x: 1.1 }] },
    { ...flat, rails: [rail], height: (x, z) => (x > 0.2 && z < -1 && z > -2 ? 2 : 0) },
  ]
  for (const track of cases) {
    const r = new Rider(track, 0, 0)
    r.speed = 10
    advance(r, track, 1, release)
    assert.equal(r.yaw, 0)
    advance(r, track, 90)
    assert.equal(r.rail, null)
  }
  const track = { ...flat, rails: [rail] }
  const r = new Rider(track, 0, 0)
  r.speed = 10
  advance(r, track, 1, release)
  assert.ok(r.yaw > 0)
  close(r.speed * Math.cos(r.yaw), 10 - 0.42 * step)
  advance(r, track, 55)
  assert.equal(r.rail, rail)
  advance(r, track, 1, { ...release, turn: 1 })
  advance(r, track, 100)
  assert.equal(r.rail, null)
  assert.ok(r.x > rail.x + 1)
})

test('charging starts score attack and cannot precharge a frozen timer', () => {
  const run = new Run()
  run.timed = true
  run.tick(hold)
  assert.ok(run.remaining < 90)
  assert.equal(run.rider.air, 0)
})
