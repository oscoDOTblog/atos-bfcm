import test from 'node:test'
import assert from 'node:assert/strict'
import { Trial, course, defaults, neutral } from '../src/playground/simulation.ts'
import { boostWindow, step } from '../src/skate.ts'

const pop = { ...neutral, jump: true }
function ride(trial, input, count) {
  for (let i = 0; i < count; i++) trial.advance(input(i, trial))
  return trial
}
const opening = (i) => (i === 0 ? pop : neutral)

test('five minutes of Ride line on the flow circuit never touch the ground', () => {
  const t = new Trial(course('Flow circuit'), defaults, true)
  let low = Infinity,
    high = 0
  ride(t, (i, trial) => trial.line(), 300 / step)
  for (let i = 0; i < 120; i++) {
    t.advance(t.line())
    low = Math.min(low, t.rider.speed)
    high = Math.max(high, t.rider.speed)
  }
  assert.equal(t.grounded, 0)
  assert.ok(t.laps >= 25, `${t.laps} laps`)
  // Alternate laps take the main loop (rail 1) and the shortcut (rail 2).
  assert.ok(t.catches.includes(1) && t.catches.includes(2))
  assert.ok(t.rider.boosts >= 2 * t.laps)
  assert.ok(low > 5 && high <= 15, `${low}–${high} m/s`)
})

test('neutral, left and right input choose the three branches at a fork', () => {
  for (const [turn, branch] of [
    [0, 1],
    [-1, 2],
    [1, 3],
  ]) {
    const t = ride(
      new Trial(course('Fork'), defaults, true),
      (i, trial) => (i === 0 ? pop : { ...neutral, turn: trial.rider.rail ? turn : 0 }),
      200,
    )
    assert.deepEqual(t.catches, [0, branch])
    assert.equal(t.grounded, 0)
  }
})

test('steering on a rail does not leave it before the fork', () => {
  const t = ride(
    new Trial(course('Fork'), defaults, true),
    (i) => (i === 0 ? pop : { ...neutral, turn: i > 70 ? -1 : 0 }),
    150,
  )
  assert.equal(t.catches[0], 0)
  assert.ok(t.rider.rail)
})

test('a side pop switches lanes and a straight pop regrinds the same rail', () => {
  for (const [turn, lane] of [
    [1, 2],
    [-1, 1],
  ]) {
    const t = ride(
      new Trial(course('Parallel'), defaults, true),
      (i) =>
        i === 0 ? pop : i >= 100 && i < 104 ? { ...neutral, turn, jump: i === 100 } : neutral,
      260,
    )
    assert.deepEqual(t.catches, [0, lane])
  }
  const again = ride(
    new Trial(course('Parallel'), defaults, true),
    (i) => (i === 0 || i === 100 ? pop : neutral),
    260,
  )
  assert.deepEqual(again.catches, [0, 0])
})

test('the staircase chains three descending rails and gains speed downhill', () => {
  // Start from the edge of the deck so the first drop lands on the top rail.
  const t = new Trial(course('Staircase'), { ...defaults, speed: 9 }, true)
  const speeds = []
  ride(
    t,
    (i, trial) => {
      if (trial.rider.rail && trial.catches.length > speeds.length) speeds.push(trial.rider.speed)
      return neutral
    },
    400,
  )
  assert.deepEqual(t.catches, [0, 1, 2])
  assert.equal(speeds.length, 3)
  assert.ok(speeds[2] > speeds[0], speeds.join(' → '))
})

test('a pop in the last 0.3 s of a rail earns a boost and an earlier pop does not', () => {
  const pace = (when) => {
    const t = new Trial(course('Straight'), defaults, true)
    let before = 0,
      after = 0,
      popped = false
    ride(
      t,
      (i, trial) => {
        const r = trial.rider
        if (popped && !after) after = r.speed
        if (i === 0) return pop
        if (!r.rail || popped) return neutral
        // Rail 0 ends at z = -16. An early pop leaves about half a second of rail.
        if (when === 'window' ? r.boosting : r.z + 16 < 4.5) {
          popped = true
          before = r.speed
          return pop
        }
        return neutral
      },
      300,
    )
    assert.ok(popped)
    return { gain: after - before, boosts: t.rider.boosts }
  }
  const timed = pace('window')
  assert.equal(timed.boosts, 1)
  assert.ok(timed.gain > 1.3, `${timed.gain}`)
  assert.equal(pace('early').boosts, 0)
  assert.equal(boostWindow, 0.3)
})

test('rolling off a rail end hops low enough to land on the next segment', () => {
  for (const [flow, ceiling] of [
    [true, 0.25],
    [false, 1],
  ]) {
    const t = new Trial(course('Straight'), { ...defaults, flow }, true)
    let left = false,
      apex = 0
    ride(
      t,
      (i, trial) => {
        if (left) apex = Math.max(apex, trial.rider.y - 0.75)
        if (trial.lastRelease !== undefined) left = true
        return opening(i)
      },
      360,
    )
    assert.ok(left)
    assert.ok(apex < ceiling, `${flow} ${apex}`)
    if (!flow) assert.ok(apex > 0.3, `${apex}`)
  }
})

test('catches keep nearly all approach speed with flow on', () => {
  const t = new Trial(course('Flow circuit'), defaults, true)
  let before = 0
  ride(
    t,
    (i, trial) => {
      if (!trial.rider.rail) before = trial.rider.speed
      return opening(i)
    },
    120,
  )
  assert.ok(t.rider.rail)
  assert.ok(t.rider.speed >= before * 0.97 - 0.05, `${before} → ${t.rider.speed}`)
})

test('flow jumps on the press, and releasing early trims a tap to the familiar 0.8 m pop', () => {
  const heights = [1, 60].map((hold) => {
    const t = new Trial(course('Straight'), { ...defaults, offset: -5 }, true)
    let apex = 0
    ride(
      t,
      (i, trial) => {
        if (i === 0) assert.equal(trial.rider.air, 0)
        if (i === 1) assert.ok(trial.rider.air > 0)
        apex = Math.max(apex, trial.rider.y)
        return { ...neutral, crouch: i < hold, jump: i === hold }
      },
      200,
    )
    return apex
  })
  assert.ok(Math.abs(heights[0] - 0.8) < 0.05, `${heights[0]}`)
  assert.ok(Math.abs(heights[1] - 1.27) < 0.03, `${heights[1]}`)
})

test('flow off keeps the original controller on every new layout', () => {
  for (const layout of ['Parallel', 'Staircase', 'Fork', 'Spiral', 'Flow circuit']) {
    const off = { ...defaults, flow: false }
    const t = ride(new Trial(course(layout), off, true), opening, 240)
    assert.equal(t.rider.boosts, 0)
  }
})
