import test from 'node:test'
import assert from 'node:assert/strict'
import { FreeLook, offsetOf, orbitOf, stickLook, stickPixelsFor } from '../src/look.ts'
import { readPad } from '../src/input.ts'

const near = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) <= e, `${a} differs from ${b}`)
const chase = { yaw: 0, pitch: 20, radius: 4 }
const frame = 1 / 60
function settle(look, seconds, grounded = true, speed = 0) {
  let out
  for (let t = 0; t < seconds; t += frame) out = look.update(frame, chase, grounded, speed)
  return out
}

test('orbits and offsets convert both ways', () => {
  for (const o of [
    chase,
    { yaw: -120, pitch: 60, radius: 2 },
    { yaw: 170, pitch: -5, radius: 6 },
  ]) {
    const { x, y, z } = offsetOf(o)
    const back = orbitOf(x, y, z)
    near(back.yaw, o.yaw)
    near(back.pitch, o.pitch)
    near(back.radius, o.radius)
  }
  // Yaw 0 sits behind a rider heading north (-Z).
  near(offsetOf({ yaw: 0, pitch: 0, radius: 3 }).z, 3)
})

test('a drag orbits the camera round a rider standing still', () => {
  const look = new FreeLook()
  assert.deepEqual(look.update(frame, chase, true, 0), { orbit: chase, focus: 0 })
  look.drag(100, 0)
  let { orbit, focus } = look.update(frame, chase, true, 0)
  assert.equal(focus, 1)
  ;({ orbit } = settle(look, 1))
  // 0.3 degrees a pixel.
  near(orbit.yaw, 30, 1e-3)
  near(orbit.pitch, 20, 1e-3)
  // Pitch stops at 80 degrees up and 10 down.
  look.drag(0, 1000)
  near(settle(look, 1).orbit.pitch, 80, 1e-3)
  look.drag(0, -1000)
  near(settle(look, 1).orbit.pitch, -10, 1e-3)
  // The wheel zooms between 1.5 and 6 metres.
  look.zoom(-5000)
  near(settle(look, 1).orbit.radius, 1.5, 1e-3)
  look.zoom(5000)
  near(settle(look, 1).orbit.radius, 6, 1e-3)
})

test('free look waits for the rider to stop, and swings back on riding off', () => {
  const look = new FreeLook()
  // Rolling, or in the air, a drag does nothing.
  look.drag(200, 0)
  assert.equal(look.update(frame, chase, true, 2).focus, 0)
  look.drag(200, 0)
  assert.equal(look.update(frame, chase, false, 0).focus, 0)
  assert.equal(look.active, false)
  look.drag(200, 0)
  settle(look, 0.5)
  assert.ok(look.active)
  // Riding off brings it back behind in 0.9 s.
  const half = settle(look, 0.45, true, 3)
  assert.ok(half.focus > 0.3 && half.focus < 0.7, `${half.focus}`)
  const done = settle(look, 0.5, true, 3)
  assert.deepEqual(done, { orbit: chase, focus: 0 })
  assert.equal(look.active, false)
})

test('the right stick looks round with a dead zone and a squared curve', () => {
  assert.equal(stickLook(0.15), 0)
  assert.equal(stickLook(-0.1), 0)
  near(stickLook(1), 1)
  near(stickLook(-1), -1)
  near(stickLook(0.575), 0.25)
  // Full stick is 600 pixels a second, and a long frame counts as 0.1 s.
  near(stickPixelsFor(1, 0.02), 12)
  near(stickPixelsFor(1, 0.5), 60)
  const pad = readPad({
    connected: true,
    mapping: 'standard',
    axes: [0, 0, 0.7, -0.4],
    buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })),
  })
  assert.equal(pad.lookX, 0.7)
  assert.equal(pad.lookY, -0.4)
})
