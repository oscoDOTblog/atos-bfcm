import test from 'node:test'
import assert from 'node:assert/strict'
import { BoxGeometry, PlaneGeometry } from 'three'
import { bridge, bridgeZ } from '../src/bridge.ts'
import { bridgeSpawn, pier, tokens } from '../src/course.ts'
import { MeshSurfaces } from '../src/mesh.ts'
import { Run } from '../src/run.ts'
import { Rider, step } from '../src/skate.ts'
import { contact, floorAt, predict, rollSpeed, slopeGravity } from '../src/terrain.ts'

const flat = { height: () => 0, halfWidth: 100, halfLength: 100, boosts: [], rails: [] }
const idle = { turn: 0, push: 0, jump: false }
const go = { ...idle, push: 1 }
const tick = (r, course, controls = idle) => r.tick(course, controls, () => {})
const close = (actual, expected, tolerance = 1e-6) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} differs from ${expected}`)

test('the center holds support at a ledge and corners smooth a sharp seam', () => {
  const ledge = { ...flat, height: (_, z) => (z < 0 ? 0 : 4) }
  const edge = contact(ledge, 0, 4, 0.1, 0)
  close(edge.y, 4)
  close(edge.pitch, 0)
  const seam = { ...flat, height: (_, z) => Math.min(2, 2 - 0.5 * z) }
  const ramp = contact(seam, 0, 2, 1, 0)
  close(ramp.pitch, Math.atan(0.5))
  const lip = contact(seam, 0, 2, 0.1, 0)
  assert.ok(lip.pitch > 0 && lip.pitch < ramp.pitch)
  close(contact(seam, 0, 2, 1, Math.PI / 2).roll, -Math.atan(0.5))
})

test('a slow approach follows a bank and a faster one releases, predicts and compresses once', () => {
  const bank = { ...flat, height: (_, z) => Math.min(2, 2 - 0.25 * z) }
  for (const speed of [5.5, 14]) {
    const r = new Rider(bank, 0, 1)
    r.speed = speed
    let launch = 0,
      predicted = 0,
      landing = 0,
      impact = 0
    for (let i = 1; i <= 180; i++) {
      tick(r, bank)
      if (!launch && r.air) {
        launch = i
        predicted = r.landingIn
      }
      if (launch && !r.air && !landing) {
        landing = i
        impact = r.compression
        assert.ok(Math.abs(r.pitch) < 0.04)
        assert.ok(r.speed > 12 && r.speed < speed)
      }
      assert.ok(r.y >= bank.height(r.x, r.z) - 1e-6)
    }
    assert.ok(r.z < -1)
    if (speed < 6) assert.equal(launch, 0)
    else {
      assert.ok(launch > 0 && landing > launch && impact > 0)
      close(predicted, (landing - launch) * step, 2 * step)
      assert.equal(r.compression, 0)
    }
  }
})

test('elevation trades speed for height and only a descending transition pumps', () => {
  close(rollSpeed(10, 1, 0, 0, 0) ** 2, 100 - 2 * slopeGravity)
  const plain = rollSpeed(6, -0.1, -0.2, -0.2, 0)
  assert.ok(plain > 6)
  assert.ok(rollSpeed(6, -0.1, -0.2, 0, 0) > plain)
  close(rollSpeed(6, -0.1, -0.2, 0, 0.6), plain)
  close(rollSpeed(6, -0.1, 0, 0.2, 0), plain)
  close(rollSpeed(12, 0, -0.2, 0, 0), 12)
  const r = new Rider(pier, 19, bridgeZ)
  r.yaw = -Math.PI / 2
  for (let i = 0; i < 360; i++) tick(r, pier, go)
  assert.ok(r.x < 17, 'a held push can restart on a steep incline')
})

test('both banks lead to the deck, and the lower lane and chip stay separate', () => {
  const chip = tokens.findIndex(([x, z]) => x === 0 && z === -14)
  assert.ok(chip >= 0)
  for (const start of [bridgeSpawn, { x: 17, z: bridgeZ, yaw: -Math.PI / 2 }]) {
    const game = new Run(start)
    let crossed = false
    for (let i = 0; i < 500; i++) {
      game.tick(go)
      if (Math.abs(game.rider.x) < 0.1) {
        close(game.rider.y, 4.25)
        crossed = true
      }
    }
    assert.ok(crossed && game.rider.x * start.x < 0)
    assert.ok(!game.collected.has(chip))
  }
  const game = new Run({ x: 0, z: -9, yaw: 0 })
  for (let i = 0; i < 240 && game.rider.z > -16; i++) {
    game.tick(go)
    close(game.rider.y, 0)
  }
  assert.ok(game.rider.z < -15.3 && game.collected.has(chip))
  close(floorAt(pier, 0, bridgeZ, 1), 0)
  close(floorAt(pier, 0, bridgeZ, 6), 4.25)
})

test('a rider can land on a triangle mesh and jump beneath it without passing through', () => {
  const slab = new BoxGeometry(12, 0.2, 12).translate(0, 2.5, 0)
  const course = { ...flat, surfaces: new MeshSurfaces(slab) }
  const below = new Rider(course, 0, 0)
  tick(below, course, { ...idle, jump: true })
  let high = 0
  for (let i = 0; i < 130; i++) {
    tick(below, course)
    high = Math.max(high, below.y)
  }
  close(high, 2.4 - 1.95, 0.002)
  close(below.y, 0)
  const above = new Rider(course, 0, 0, 3)
  close(above.y, 2.6)
  tick(above, course, { ...idle, jump: true })
  assert.ok(above.landingIn > 0.5)
  for (let i = 0; i < 100; i++) tick(above, course)
  close(above.y, 2.6)
  assert.equal(above.air, 0)
})

test('swept capsule stops at a thin wall even in a single long move, and glances along it', () => {
  const wall = new PlaneGeometry(20, 6).translate(0, 3, -2)
  const surfaces = new MeshSurfaces(wall)
  const course = { ...flat, surfaces }
  const hit = surfaces.sweep(0, 0, 0, 0, 0, -100)
  close(hit.fraction, 1.78 / 100)
  close(hit.nz, 1)
  const r = new Rider(course, 0, 0)
  r.speed = 60
  r.yaw = Math.PI / 6
  for (let i = 0; i < 24; i++) {
    tick(r, course)
    assert.ok(r.z >= -1.781)
  }
  assert.ok(r.x > 3 && r.speed > 10)
  assert.ok(predict(course, 0, 0, 0, 0, 7, -22).blocked)
  assert.ok(bridge.cameraFraction(0, 1, bridgeZ, 10, 0, 0) < 0.55)
})

test('a mesh in the corrected flight path prevents a rail assist', () => {
  const post = new BoxGeometry(0.15, 4, 0.2).translate(0.5, 2, -1.9)
  const course = {
    ...flat,
    surfaces: new MeshSurfaces(post),
    rails: [{ x: 0.9, y: 0.75, start: -18, end: -1 }],
  }
  const r = new Rider(course, 0, 0)
  r.speed = 10
  tick(r, course, { ...idle, jump: true })
  close(r.yaw, 0)
  for (let i = 0; i < 100; i++) tick(r, course)
  assert.equal(r.rail, null)
})
