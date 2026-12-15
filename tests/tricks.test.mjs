import test from 'node:test'
import assert from 'node:assert/strict'
import { Run } from '../src/run.ts'
import { Combo, bankDelay, spinPoints } from '../src/tricks.ts'
import { step } from '../src/skate.ts'
import { bowlSpawn, lineSpawn, wallSpawn } from '../src/course.ts'
import tuning from '../docs/BFCM-tuning.json' with { type: 'json' }

const idle = { turn: 0, push: 0, jump: false }
const go = { ...idle, push: 1 }
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-7, `${a} differs from ${b}`)
const coast = () => {
  const run = new Run({ x: 2, z: 28, yaw: 0 }, true)
  run.rider.speed = 3
  return run
}
function advance(run, n, input = idle) {
  for (let i = 0; i < n; i++) run.tick(input)
}

test('five ridden kickflips apply the repeat floor and bank 550 only once', () => {
  const run = coast()
  const c = run.tricks.combo
  for (const sum of [200, 350, 450, 500, 550]) {
    run.tick({ ...idle, jump: true, flip: true })
    assert.equal(run.tricks.pose.name, 'Kickflip')
    advance(run, 76)
    assert.equal(c.pending, sum)
    assert.equal(run.score, 0)
  }
  assert.equal(bankDelay, tuning.scoring.bankDelay)
  assert.equal(c.factor, 0.25)
  advance(run, Math.floor((bankDelay - c.idle) / step))
  assert.equal(run.score, 0)
  run.tick(idle)
  assert.equal(run.score, 550)
  assert.equal(c.pending, 0)
  advance(run, 500)
  assert.equal(run.score, 550)
  c.add('Kickflip', 200)
  assert.equal(c.pending, 200)
})

test('late flip needs remaining airtime, shares repeat history and cannot score before landing', () => {
  const run = coast()
  const c = run.tricks.combo
  for (const [delay, points] of [
    [24, 300],
    [0, 150],
    [40, 50],
  ]) {
    const before = c.pending
    run.tick({ ...idle, jump: true, flip: !delay })
    if (delay) {
      advance(run, delay - 1)
      run.tick({ ...idle, flip: true })
    }
    assert.equal(
      run.tricks.pose.name,
      delay === 24 ? 'Late Kickflip' : delay ? 'Ollie' : 'Kickflip',
    )
    assert.equal(c.pending, before)
    advance(run, 75 - delay)
    assert.equal(c.pending, before + points)
  }
})

test('directional tricks, interrupted grabs and half-turn thresholds', () => {
  for (const [turn, flip, grab] of [
    [-1, 'Hardflip', 'Method'],
    [0, 'Kickflip', 'Indy'],
    [1, '360 Flip', 'Nose Grab'],
  ]) {
    for (const [name, input] of [
      [flip, { flip: true }],
      [grab, { grab: true }],
    ]) {
      const run = coast()
      run.tick({ ...idle, turn, ...input, jump: true })
      advance(run, 69, { ...idle, ...input })
      assert.equal(run.tricks.combo.last, name)
      assert.equal(
        run.tricks.combo.pending,
        tuning.scoring.flipPoints[name] ?? tuning.scoring.grabPoints[name],
      )
    }
  }
  const short = coast()
  short.tick({ ...idle, jump: true, grab: true })
  advance(short, 70)
  assert.equal(short.tricks.combo.last, 'Ollie')
  for (const [degrees, points] of [
    [144, 0],
    [-145, 150],
    [325, 400],
    [505, 750],
    [685, 1200],
    [865, 2000],
  ])
    assert.equal(spinPoints(degrees).points, points)
})

test('a long spine flight chains a flip, grab and spin exactly once', () => {
  const run = new Run(bowlSpawn, true)
  advance(run, 300, { ...go, flip: true, grab: true, spin: true })
  const c = run.tricks.combo
  assert.equal(c.count, 4)
  assert.equal(c.pending, 150 + 200 + 200 + 400)
  assert.equal(c.last, '360° spin')
  assert.equal(run.score, 0)
  assert.equal(run.combo, 0)
})

test('two seconds of grinding earn 308 and the next entry keeps its repeat factor', () => {
  const c = new Combo()
  for (const factor of [1, 0.75, 0.5, 0.25]) {
    const before = c.pending
    for (let i = 0; i < 240; i++) {
      c.hold('50-50')
      assert.equal(c.tick(false), 0)
    }
    close(c.pending - before, 308 * factor)
    c.hold(null)
  }
  for (const [name, rate] of [
    ['Boardslide', 125],
    ['Darkslide', 187.5],
  ]) {
    const before = c.pending
    c.hold(name)
    for (let i = 0; i < 120; i++) c.tick(true)
    close(c.pending - before, (name === 'Boardslide' ? 150 : 300) + rate)
    c.hold(null)
  }
})

test('rail contact fixes the grind family, short approaches truncate flips and slides have more drag', () => {
  const speeds = []
  for (const [name, button] of [
    ['50-50', {}],
    ['Boardslide', { grab: true }],
    ['Darkslide', { flip: true }],
  ]) {
    const run = new Run(lineSpawn, true)
    for (let i = 0; i < 275; i++) {
      run.tick(i >= 255 || name === 'Darkslide' ? { ...go, ...button } : go)
      assert.ok(!run.tricks.pose.name.includes('flip'))
    }
    const c = run.tricks.combo
    assert.equal(c.count, 1)
    assert.equal(c.held, name)
    assert.equal(run.score, 100) // The sun chip is immediate and independent.
    advance(run, 15, go)
    assert.equal(c.held, name)
    speeds.push(run.rider.speed)
    run.tick({ ...go, jump: true })
    assert.equal(c.held, null)
    const pending = c.pending
    advance(run, 12, go)
    assert.equal(c.pending, pending)
    assert.equal(c.idle, 0)
  }
  assert.ok(speeds[0] > speeds[1])
  close(speeds[1], speeds[2])
})

test('a manual bridges after 0.20 s and starts scoring after a further 0.72 s', () => {
  const run = coast()
  const c = run.tricks.combo
  c.add('Ollie', 50)
  const hold = { ...idle, manual: true }
  advance(run, 23, hold)
  assert.equal(run.tricks.pose.name, '')
  assert.ok(c.idle > 0)
  run.tick(hold)
  assert.equal(run.tricks.pose.name, 'Manual')
  assert.equal(c.idle, 0)
  advance(run, 86, hold)
  assert.equal(c.pending, 50)
  advance(run, 120, hold)
  close(c.pending, 50 + 50 + 62.5)
  run.tick({ ...hold, push: -1 })
  assert.equal(c.held, null)
  advance(run, 405)
  assert.equal(run.score, 163)
  const still = new Run(undefined, true)
  advance(still, 500, hold)
  assert.equal(still.tricks.combo.count, 0)
})

test('wallplants replace interrupted air tricks and recovery clears only the open line', () => {
  const run = new Run(wallSpawn, true)
  for (let i = 0; i < 300; i++) run.tick({ ...go, jump: i === 144, flip: true })
  assert.equal(run.tricks.combo.pending, 300)
  assert.equal(run.tricks.combo.last, 'Wallplant')
  run.award('Sun chip', 100)
  run.recover()
  assert.equal(run.score, 100)
  assert.equal(run.tricks.combo.count, 0)
  assert.equal(run.tricks.pose.name, '')
})

test('classic timed runs ignore trick buttons, keeping arcade points and clock separate', () => {
  const normal = new Run(lineSpawn),
    extra = new Run(lineSpawn)
  normal.timed = extra.timed = true
  advance(normal, 500, go)
  advance(extra, 500, { ...go, spin: true, manual: true, grab: true, flip: true })
  assert.equal(extra.tricks, undefined)
  assert.equal(extra.score, normal.score)
  assert.equal(extra.combo, normal.combo)
  assert.equal(extra.remaining, normal.remaining)
  close(extra.rider.z, normal.rider.z)
})

test('every flip and grab in the tuning table is selectable and pays its base points', () => {
  for (const [action, table] of [
    ['flip', tuning.scoring.flipPoints],
    ['grab', tuning.scoring.grabPoints],
  ]) {
    const earned = {}
    for (const manual of [false, true]) {
      for (const push of action === 'grab' ? [0, -1] : [0]) {
        for (const turn of [-1, 0, 1]) {
          const run = coast()
          const input = { ...idle, turn, manual, push, [action]: true }
          run.tick({ ...input, jump: true })
          advance(run, 15, { ...input, turn: 0 })
          advance(run, 65)
          earned[run.tricks.combo.last] = run.tricks.combo.pending
        }
      }
    }
    assert.deepEqual(earned, table)
  }
})
