import test from 'node:test'
import assert from 'node:assert/strict'
import { Trial, course, defaults, neutral, bowl } from '../src/playground/simulation.ts'
import { step } from '../src/skate.ts'

const track = course('Sandbox')
function rider(x, z, yaw, speed, setup = defaults) {
  const t = new Trial(track, { ...setup, offset: x, speed }, true)
  const r = t.rider
  r.z = z
  r.y = track.height(x, z)
  r.yaw = yaw
  return t
}
function ride(t, count, input = () => neutral, each = () => {}) {
  for (let i = 0; i < count; i++) {
    t.advance(input(i, t))
    each(t.rider, i)
  }
  return t
}

test('a slow run straight up the quarter pipe reverts and rolls back out', () => {
  let top = 0
  const t = ride(rider(0.6, -14, 0, 7), 420, undefined, (r) => (top = Math.max(top, r.y)))
  const r = t.rider
  assert.equal(r.reverts, 1)
  assert.ok(top > 1 && top < 2, `${top}`)
  assert.ok(Math.cos(r.yaw) < -0.99, 'heading back down the plaza')
  assert.ok(r.speed > 5 && r.y === 0, `${r.speed} at ${r.y}`)
})

test('an angled run carves back down the transition without stalling', () => {
  let slowest = Infinity
  const t = ride(rider(-8, -14, 0.6, 8), 320, undefined, (r, i) => {
    if (i > 150) slowest = Math.min(slowest, r.speed)
  })
  assert.equal(t.rider.reverts, 0)
  assert.ok(Math.cos(t.rider.yaw) < 0, 'turned to face +Z')
  assert.ok(slowest > 2, `${slowest}`)
})

test('the platform side and ledge sides act as walls', () => {
  let high = 0
  const side = ride(
    rider(0, -14, Math.PI / 2, 6),
    120,
    undefined,
    (r) => (high = Math.max(high, r.y)),
  )
  assert.equal(high, 0)
  assert.ok(side.rider.x < 3 && Math.sin(side.rider.yaw) < 0, 'bounced back toward -X')
  const ledge = ride(rider(11, -11, Math.PI / 2, 5), 120)
  assert.ok(ledge.rider.x < 13.45 && ledge.rider.y === 0)
})

test('an ollie lands on a ledge top, and popping at the inner edge catches its grind', () => {
  let landed = false
  ride(
    rider(19, -11, -Math.PI / 2, 5),
    80,
    (i) => ({ ...neutral, jump: i === 0 }),
    (r) => {
      if (!r.air && !r.rail && Math.abs(r.y - 0.43) < 1e-6) landed = true
    },
  )
  assert.ok(landed)
  const grind = ride(rider(11, -11, Math.PI / 2, 5), 90, (i) => ({ ...neutral, jump: i === 0 }))
  const edge = track.rails.findIndex(
    (rail) => rail.points?.[0].x === 13.45 && rail.points[0].z < -11,
  )
  assert.deepEqual(grind.catches, [edge])
})

test('rolling into the bowl reaches the floor and carries out the far wall', () => {
  let deepest = 0,
    out = false
  ride(rider(bowl.x, bowl.z + 8, 0, 8), 240, undefined, (r) => {
    deepest = Math.min(deepest, r.y)
    if (deepest < -1.5 && r.z < bowl.z - bowl.radius) out = true
  })
  assert.ok(deepest <= -bowl.depth + 0.01, `${deepest}`)
  assert.ok(out)
})

test('five minutes of random steering and pops never stall and reach every level', () => {
  let seed = 7
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  const t = new Trial(track, defaults, true)
  let stall = 0,
    worst = 0,
    turn = 0,
    low = 0,
    high = 0
  ride(
    t,
    300 / step,
    (i, trial) => {
      if (i % 90 === 0) turn = random() * 2 - 1
      const line = trial.line()
      return { ...line, turn, jump: line.jump || i % 300 === 150 }
    },
    (r) => {
      stall = r.speed < 0.5 ? stall + 1 : 0
      worst = Math.max(worst, stall)
      low = Math.min(low, r.y)
      high = Math.max(high, r.y)
    },
  )
  assert.ok(worst * step < 1, `${worst} ticks below 0.5 m/s`)
  assert.ok(low < -1.5 && high >= 2, `${low} to ${high}`)
  assert.ok(t.catches.length > 0)
})

test('with flow off the rider still stalls on the transition, as on the pier', () => {
  const t = ride(rider(0.6, -14, 0, 7, { ...defaults, flow: false }), 420)
  assert.equal(t.rider.speed, 0)
  assert.ok(t.rider.y > 1)
})
