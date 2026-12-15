import test from 'node:test'
import assert from 'node:assert/strict'
import { pathOf, atDistance, lipFace } from '../src/rails.ts'
import { boxSpawn, cableSpawn, copingSpawn, pier, slideBox } from '../src/course.ts'
import { Rider, step } from '../src/skate.ts'
import { Run } from '../src/run.ts'
import { popSpeed } from '../src/motion.ts'
import tuning from '../docs/BFCM-tuning.json' with { type: 'json' }

const idle = { push: 0, turn: 0, jump: false }
const ride = { ...idle, push: 1 }
const brake = { ...idle, push: -1 }
const pop = { ...idle, jump: true }
const close = (a, b, tolerance = 1e-7) =>
  assert.ok(Math.abs(a - b) < tolerance, a + ' differs from ' + b)
function until(run, ready, input = ride, limit = 720) {
  for (let i = 0; i < limit; i++) {
    if (ready(run.rider)) return
    run.tick(input)
  }
  assert.fail('did not reach ' + ready)
}

test('the launch rail links distinct swaying cables on desktop and after a single touch push', () => {
  for (const touch of [false, true]) {
    const run = new Run(cableSpawn, true)
    const go = touch ? { ...idle, cruise: true } : ride
    run.tick({ ...ride, cruise: touch })
    until(run, (r) => r.air, go)
    close(run.rider.speed, 13)
    close(run.rider.vy, popSpeed(0, true))
    for (const cable of run.cables) {
      until(run, (r) => r.rail === cable, go, 120)
      assert.equal(run.linkedCables, cable === run.cables[1])
      assert.ok(Math.abs(cable.velocity) > 0)
      for (let i = 0; i < 30; i++) {
        run.tick(go)
        const r = run.rider
        const p = atDistance(cable, r.railDistance, r.railDirection)
        close(r.x, p.x)
        close(r.y, p.y)
      }
      close(run.rider.speed, cable.pace)
      assert.ok(Math.abs(cable.offset) > 0.1)
    }
    until(run, (r) => !r.rail && !r.air, go, 200)
    assert.ok(run.rider.z < -20 && run.rider.speed > 10)
    assert.equal(run.linkedCables, false)
  }
})

test('a charged launch consumes the release even if held through the cable catch', () => {
  const run = new Run(cableSpawn, true)
  until(run, (r) => r.rail)
  const hold = { ...ride, crouch: true }
  until(run, (r) => r.air, hold)
  close(run.rider.vy, popSpeed(0.5, true))
  until(run, (r) => r.rail === run.cables[0], hold)
  run.tick(pop)
  assert.equal(run.rider.rail, run.cables[0])
  run.tick(pop)
  assert.ok(run.rider.air)
})

test('power operates only forward and braking wins over the motor', () => {
  const drive = pier.rails.find((r) => r.drive)
  for (const sign of [1, -1]) {
    const p = atDistance(drive, 3, sign)
    const r = new Rider(pier, p.x, p.z)
    Object.assign(r, { rail: drive, y: p.y, yaw: p.yaw, speed: 8 })
    r.tick(pier, idle, () => {})
    if (sign === 1) close(r.speed, 8 + drive.drive.acceleration * step)
    else assert.ok(r.speed < 8.02)
    const speed = r.speed
    r.tick(pier, brake, () => {})
    assert.ok(r.speed < speed)
  }
})

test('cable impulses are bounded, damped, fixed at the anchors and isolated between runs', () => {
  const a = new Run(cableSpawn).cables[0]
  const b = new Run(cableSpawn).cables[0]
  const path = pathOf(a)
  a.kick(a.a.x, a.a.z, 80, 0, true)
  close(a.velocity, 0)
  a.kick(a.a.x, (a.a.z + a.b.z) / 2, 80, 0, true)
  for (let i = 0; i < 1800; i++) {
    a.advance(step)
    assert.ok(Math.abs(a.offset) <= 0.64)
    if (i === 29) assert.ok(a.offset > 0.5)
  }
  assert.ok(Math.abs(a.offset) < 0.01)
  assert.notEqual(pathOf(a), path)
  assert.deepEqual(a.points[0], a.a)
  assert.deepEqual(a.points.at(-1), a.b)
  close(b.offset, 0)
  close(b.velocity, 0)
})

test('a sideways cable exit pushes the cable back and recovery cancels the link', () => {
  const run = new Run(cableSpawn, true)
  until(run, () => run.linkedCables)
  const span = run.rider.rail
  run.tick({ ...pop, turn: -1 })
  assert.ok(span.velocity > 0)
  for (let i = 0; i < 60; i++) {
    run.tick(idle)
    assert.notEqual(run.rider.rail, span)
  }
  run.recover()
  assert.equal(run.linkedCables, false)
  assert.equal(run.tricks.combo.count, 0)
})

test('cable multiplier covers entry and hold with the same repeat factor', () => {
  const run = new Run(cableSpawn, true)
  const c = run.tricks.combo
  until(run, (r) => r.rail === run.cables[0], ride)
  const before = c.pending
  const factor = c.factor
  assert.equal(c.held, '50-50')
  for (let i = 0; i < 30; i++) run.tick(ride)
  close(
    c.pending - before,
    30 * step * tuning.scoring.grind.perSecond * tuning.scoring.ropeMultiplier * factor,
  )
  const second = new Run(cableSpawn, true)
  const cable = second.cables[0]
  Object.assign(second.rider, { ...cable.points[5], rail: cable, speed: 12 })
  second.tick(ride)
  const rate = tuning.scoring.grind
  close(
    second.tricks.combo.pending,
    (rate.start + rate.perSecond * step) * tuning.scoring.ropeMultiplier,
  )
})

test('looking down the rim from the other direction swaps inward, flat and blocked rims have no drop', () => {
  const rail = pier.rails.find((r) => r.coping)
  const p = atDistance(rail, 5, 1)
  const face = lipFace(pier, p)
  assert.ok(face.slope > 0.6)
  assert.equal(lipFace(pier, atDistance(rail, 5, -1)).side, -face.side)
  assert.equal(lipFace({ ...pier, height: () => 2.4 }, p), undefined)
  const blocked = { floor: () => undefined, sweep: () => ({ fraction: 0.1 }) }
  assert.equal(lipFace({ ...pier, surfaces: blocked }, p), undefined)
})

test('only sustained inward steering tips over the rim and transfers momentum without teleporting', () => {
  const run = new Run(copingSpawn, true)
  const r = run.rider
  until(run, (r) => r.railAge > 0.3)
  for (const [turn, count] of [
    [-1, 30],
    [1, 10],
    [0, 2],
  ]) {
    for (let i = 0; i < count; i++) run.tick({ ...ride, turn })
    assert.ok(r.rail && !r.tipping)
  }
  const speed = r.speed
  let tipped = false
  for (let i = 0; i < 100 && r.rail; i++) {
    const { x, y, z } = r
    run.tick({ ...ride, turn: 1 })
    tipped ||= r.tipping
    assert.ok(Math.hypot(r.x - x, r.y - y, r.z - z) < 0.11)
  }
  assert.ok(tipped && !r.rail && !r.air)
  assert.ok(r.speed > speed)
  close(r.y, pier.height(r.x, r.z))
  assert.ok(r.pitch < 0)
  for (let i = 0; i < 56; i++) {
    run.tick(ride)
    assert.ok(!r.rail)
  }
})

test('rim stall stops held scoring, then allows either a jump or a roll into the bowl', () => {
  for (const jump of [true, false]) {
    const run = new Run(copingSpawn, true)
    until(run, (r) => r.railAge > 0.35)
    until(run, (r) => r.hanging, brake)
    const pending = run.tricks.combo.pending
    for (let i = 0; i < 20; i++) run.tick(idle)
    close(run.tricks.combo.pending, pending)
    if (jump) run.tick(pop)
    else until(run, (r) => !r.rail, idle, 65)
    assert.equal(!!run.rider.air, jump)
    assert.ok(!run.rider.hanging && !run.rider.tipping)
    assert.ok(jump ? run.rider.vy > 5 : run.rider.y < 2)
  }
})

function boxRun(choice = {}) {
  const run = new Run(boxSpawn, true)
  until(run, (r) => r.z < 11)
  run.tick({ ...pop, ...choice })
  assert.equal(run.rider.box.state, 'entry')
  assert.equal(run.tricks.combo.pending, 0)
  until(run, (r) => !r.air, idle, 85)
  return run
}

test('only an actual pop landing on the marked top earns a slide', () => {
  const roll = new Run(boxSpawn, true)
  until(roll, (r) => r.z < 4)
  assert.equal(roll.rider.box, undefined)
  const miss = new Run(boxSpawn, true)
  until(miss, (r) => r.z < 11)
  miss.tick(pop)
  assert.ok(miss.rider.box)
  miss.rider.x = slideBox.x + 1.4
  until(miss, (r) => !r.air, idle)
  assert.equal(miss.rider.box, undefined)
  assert.equal(miss.tricks.combo.count, 0)
})

test('Casper, Nose Casper and Primo all use the slide table and block pushing and tuck gain', () => {
  for (const [input, name] of [
    [{}, 'Casper'],
    [{ manual: true }, 'Nose Casper'],
    [{ grab: true }, 'Primo'],
  ]) {
    const run = boxRun(input)
    const c = run.tricks.combo
    const entry = run.rider.speed
    assert.equal(c.held, name)
    for (let i = 0; i < 45; i++) run.tick(i < 10 ? ride : { ...idle, crouch: true })
    close(run.rider.speed, entry - 2 * step * 45)
    const { start, perSecond } = tuning.scoring.casper
    close(c.pending, start + perSecond * step * 46)
    assert.equal(c.count, 1)
  }
})

test('spinning on the box awards each completed half-turn once and keeps the line of travel', () => {
  const run = boxRun()
  const { x, yaw } = run.rider
  const c = run.tricks.combo
  const pending = c.pending
  for (let i = 0; i < 115; i++) run.tick({ ...idle, turn: 1 })
  const turns = Math.floor((run.tricks.pose.degrees + 35) / 180)
  assert.ok(turns >= 1)
  close(c.pending - pending, 115 * step * 125 + turns * tuning.scoring.casperSpin)
  assert.equal(c.count, 1)
  close(run.rider.x, x)
  close(run.rider.yaw, yaw)
})

test('brake, exit key, pop, slow speed and running out of box all flip back to wheels', () => {
  for (const kind of ['brake', 'key', 'pop', 'slow', 'end']) {
    const run = boxRun()
    if (kind === 'slow') run.rider.speed = 1.4
    if (kind === 'end') until(run, (r) => r.air, idle, 180)
    else
      run.tick(
        kind === 'brake' ? brake : kind === 'pop' ? pop : { ...idle, exitSlide: kind === 'key' },
      )
    assert.equal(run.rider.box.state, 'exit')
    assert.ok(run.rider.air)
    assert.equal(run.tricks.combo.held, null)
    const earned = run.tricks.combo.pending
    until(run, (r) => !r.air, idle, 120)
    assert.equal(run.rider.box, undefined)
    close(run.tricks.combo.pending, earned)
  }
})

test('reversing on a long box keeps completed half-turns and resets partial rotation', () => {
  const run = boxRun()
  const r = run.rider
  const c = run.tricks.combo
  const before = c.pending
  // Feed the scoring layer a controlled turn, a short reversal and a second turn.
  let degrees = 0
  r.box.pose = () => ({ name: 'Casper', phase: 1, degrees })
  const increments = [...Array(30).fill(5), ...Array(20).fill(-5), ...Array(30).fill(5)]
  for (const delta of increments) {
    degrees += delta
    run.tricks.tick(r, idle)
  }
  close(
    c.pending - before,
    2 * tuning.scoring.casperSpin + increments.length * step * tuning.scoring.casper.perSecond,
  )
  assert.equal(c.last, 'Casper + 360°')
  assert.equal(c.count, 1)
})

test('a low-speed stall on a regular line clears it sideways instead of hanging', () => {
  const track = {
    ...pier,
    rails: [{ x: 0, y: 0.8, start: -15, end: 10 }],
    surfaces: undefined,
    height: () => 0,
  }
  const r = new Rider(track, 0, 0)
  Object.assign(r, { rail: track.rails[0], speed: 1.3, y: 0.8 })
  for (let i = 0; i < 40 && !r.air; i++) r.tick(track, { ...idle, turn: -1 }, () => {})
  assert.ok(r.air && !r.rail && !r.hanging)
  close(r.speed * Math.sin(r.yaw), -1.5)
  for (let i = 0; i < 90; i++) {
    r.tick(track, idle, () => {})
    assert.ok(!r.rail)
  }
  assert.ok(r.x < -0.5 && !r.air)
})
