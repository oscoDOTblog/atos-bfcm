import test from 'node:test'
import assert from 'node:assert/strict'
import { BoxGeometry } from 'three'
import { MeshSurfaces } from '../src/mesh.ts'
import { pier, bowlSpawn, copingSpawn, lineSpawn, wallSpawn, spine } from '../src/course.ts'
import { Rider, step } from '../src/skate.ts'
import { Run } from '../src/run.ts'
import { atDistance, pathOf, planRail } from '../src/rails.ts'

const go = { turn: 0, push: 1, jump: false }
const idle = { ...go, push: 0 }
const flat = { height: () => 0, halfLength: 100, halfWidth: 100, rails: [], boosts: [] }
const noop = () => {}
const close = (a, b, tolerance = 1e-6) =>
  assert.ok(Math.abs(a - b) < tolerance, `${a} differs from ${b}`)

test('a practice run follows the rise, clears the gap, then descends and rolls away', () => {
  const run = new Run(lineSpawn)
  const seen = new Set()
  let up = false,
    down = false,
    gap = false
  for (let i = 0; i < 530; i++) {
    run.tick(go)
    const r = run.rider
    if (r.rail) {
      seen.add(r.rail)
      if (r.pitch > 0.05) up = true
      if (r.pitch < -0.05) down = true
    }
    if (r.z > 40.5 && r.z < 41.5) {
      assert.ok(r.air && r.y > 1.25)
      gap = true
    }
  }
  assert.equal(seen.size, 2)
  assert.ok(up && down && gap)
  assert.ok(!run.rider.rail && !run.rider.air && run.rider.z > 49)
})

test('steering away even late in a transfer cancels the catch and leaves a playable landing', () => {
  const run = new Run(lineSpawn)
  let first,
    steered = false,
    landed = false
  for (let i = 0; i < 460; i++) {
    const r = run.rider
    if (r.rail) first ??= r.rail
    if (first && r.air && r.z > 41.8) steered = true
    run.tick(steered && r.air ? { ...go, turn: 1 } : go)
    if (steered) {
      assert.equal(r.rail, null)
      if (!r.air) landed = true
    }
  }
  assert.ok(landed && run.rider.speed > 3 && run.rider.z > 45)
})

test('arc length carries across joints in either direction and a steep stall reverses', () => {
  const rail = {
    points: [
      { x: 0, y: 1, z: 0 },
      { x: 3, y: 1, z: 0 },
      { x: 3, y: 1, z: 4 },
    ],
  }
  close(pathOf(rail).length, 7)
  for (const sign of [-1, 1]) {
    const p = atDistance(rail, 3 - sign * 0.02, sign)
    const r = new Rider(flat, p.x, p.z)
    Object.assign(r, { yaw: p.yaw, y: p.y, rail, speed: 12 })
    r.tick(flat, idle, noop)
    const dest = atDistance(rail, 3 + sign * (r.speed * step - 0.02), sign)
    close(r.x, dest.x)
    close(r.z, dest.z)
    close(r.yaw, dest.yaw)
  }
  const ramp = {
    points: [
      { x: 0, y: 0.5, z: 0 },
      { x: 8, y: 4.5, z: 0 },
    ],
  }
  const r = new Rider(flat, 4, 0)
  Object.assign(r, { rail: ramp, speed: 2, y: 2.5, yaw: Math.PI / 2 })
  r.tick(flat,idle,noop)
  // Rail gravity is 9.81 m/s². Check the first step and reversal after a second.
  close(r.speed,2-(1.2+9.81/Math.sqrt(5))*step)
  for (let i = 1; i < 120; i++) r.tick(flat, idle, noop)
  assert.ok(r.rail === ramp && r.x < 4 && r.y < 2.5 && r.speed > 2)
})

test('inclined crossings use along-path speed and reject short or blocked approaches', () => {
  const start = { x: 0, y: 0, z: 0 }
  const rail = {
    points: [
      { x: 1, y: 0.4, z: 0.5 },
      { x: 10, y: 0.85, z: 0.5 },
    ],
  }
  const plan = (r, surfaces) =>
    planRail({ ...flat, rails: [r], surfaces }, start, 10, 6, 0, null, 0)
  const result = plan(rail)
  assert.ok(result)
  close(result.vx, 10)
  const hit = atDistance(rail, result.distance, result.sign)
  close(hit.x, result.time * 10)
  close(hit.z, result.time * result.vz)
  close(hit.y, 6 * result.time - 0.5 * 21.582 * result.time ** 2)
  assert.equal(plan({ points: [rail.points[0], { x: 5, y: 0.6, z: 0.5 }] }), undefined)
  const wall = new MeshSurfaces(new BoxGeometry(0.1, 4, 4).translate(2, 2, 0))
  assert.equal(plan(rail, wall), undefined)
  const blockedExit = new MeshSurfaces(new BoxGeometry(0.1, 4, 4).translate(5, 2, 0))
  assert.equal(plan(rail, blockedExit), undefined)
})

test('coping turns the rider along the rim and a side pop breaks free', () => {
  const run = new Run(copingSpawn)
  let entry
  for (let i = 0; i < 350; i++) {
    run.tick(go)
    const r = run.rider
    if (r.rail) {
      assert.ok(r.rail.coping)
      entry ??= r.yaw
      close(Math.hypot(r.x + spine.radius, r.z - spine.z), spine.radius, 0.012)
    }
  }
  const r = run.rider
  assert.ok(r.rail && Math.abs(r.yaw - entry) > 1)
  run.tick({ ...go, jump: true, turn: 1 })
  for (let i = 0; i < 130; i++) {
    run.tick(go)
    assert.equal(r.rail, null)
  }
  assert.equal(r.air, 0)
})

test('both bowls support a spine transfer and a banked carve away from it', () => {
  for (const sign of [-1, 1]) {
    const start = { ...bowlSpawn, x: bowlSpawn.x * sign, yaw: bowlSpawn.yaw * sign }
    const run = new Run(start)
    let air = false
    for (let i = 0; i < 300; i++) {
      run.tick(go)
      if (run.rider.spine && run.rider.y > 3) air = true
    }
    assert.ok(air && sign * run.rider.x > 4 && !run.rider.air)
    assert.match(run.last, /Spine transfer/)
    const carve = new Run(start)
    let banked = false
    for (let i = 0; i < 200; i++) {
      carve.tick({ ...go, turn: 1 })
      assert.ok(!carve.rider.spine)
      if (Math.abs(carve.rider.roll) > 0.2) banked = true
    }
    assert.ok(banked && Math.abs(carve.rider.z - spine.z) > 2)
  }
})

test('a deliberate wallplant reflects once, holds for 150 ms and awards on landing', () => {
  const run = new Run(wallSpawn)
  const r = run.rider
  for (let i = 0; i < 200 && r.z > -9.5; i++) run.tick(go)
  run.tick({ ...go, jump: true })
  const speed = r.speed
  for (let i = 0; i < 100 && !r.wallTime; i++) run.tick(go)
  close(r.wallTime, 0.15)
  close(r.speed, speed * 0.8)
  assert.ok(Math.cos(r.yaw) < -0.99 && r.vy >= 0)
  const z = r.z
  for (let i = 0; i < 18; i++) run.tick(go)
  close(r.z, z)
  close(r.wallTime, 0)
  assert.equal(run.score, 0)
  for (let i = 0; i < 70; i++) run.tick(go)
  assert.ok(r.z > z + 1 && !r.air)
  assert.equal(run.score, 300)
  assert.match(run.last, /Wallplant/)
})

test('pushing into a pillar recovers, while standing still and braking stay put', () => {
  const run = new Run(wallSpawn)
  const before = run.rider
  for (let i = 0; i < 300 && run.rider === before; i++) run.tick(go)
  assert.notEqual(run.rider, before)
  assert.ok(run.rider.z > before.z + 1 && run.rider.z < wallSpawn.z)
  assert.equal(run.score, 0)
  const restored = run.rider
  for (let i = 0; i < 300; i++) run.tick(i < 150 ? idle : { ...idle, push: -1 })
  assert.equal(run.rider, restored)
  for (let i = 0; i < 240; i++) run.tick(go)
  assert.equal(run.rider, restored)
  assert.ok(restored.z < before.z - 1)
})

test('manual and out-of-bounds recovery preserve the score, chips and running clock', () => {
  const run = new Run(lineSpawn)
  run.timed = true
  for (let i = 0; i < 300; i++) run.tick(go)
  const { score, remaining } = run
  const chips = [...run.collected]
  assert.ok(run.rider.rail && score > 0 && chips.length)
  run.recover()
  assert.ok(!run.rider.rail && !run.rider.air && !run.rider.speed)
  close(run.remaining, remaining)
  for (const bad of [{ x: NaN }, { z: -36 }, { y: -2 }]) {
    Object.assign(run.rider, bad)
    run.tick(go)
    assert.ok(Number.isFinite(run.rider.x) && run.rider.z > 20 && run.rider.y === 0)
  }
  assert.deepEqual([...run.collected], chips)
  assert.equal(run.score, score)
  close(run.remaining, remaining - 3 * step)
})
