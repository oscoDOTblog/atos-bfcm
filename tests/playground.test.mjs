import test from 'node:test'
import assert from 'node:assert/strict'
import { BoxGeometry } from 'three'
import { MeshSurfaces } from '../src/mesh.ts'
import { Trial, course, defaults, correction, layouts, neutral } from '../src/playground/simulation.ts'
import { step } from '../src/skate.ts'

const pop = { ...neutral, jump: true }
const jump = (tick) => (tick === 0 ? pop : neutral)
function run(trial, input = jump, count = 120) {
  for (let i = 0; i < count; i++) trial.advance(input(i))
  return trial
}

test('the same 12 ticks of full input reproduce the old miss and preserve experimental contact', () => {
  const track = course('Straight')
  const current = new Trial(track, defaults, false)
  const experiment = new Trial(track, defaults, true)
  let steering = 0
  for (let i = 0; i < 120; i++) {
    const input = Object.freeze(correction(i))
    steering += Math.abs(input.turn)
    current.advance(input)
    experiment.advance(input)
    if (i === 12) {
      assert.ok(current.rider.declinedRail)
      assert.ok(!experiment.rider.declinedRail)
    }
  }
  assert.equal(steering * step, 0.1)
  assert.equal(current.firstCatch, undefined)
  assert.equal(current.result, 'Missed')
  assert.equal(experiment.firstCatch, 53)
  assert.equal(experiment.rider.rail, track.rails[0])
  assert.equal(experiment.state, 'Grinding')
})

test('assistance can reacquire after takeoff and never adds upward speed in flight', () => {
  const setup = { ...defaults, radius: 0.25 }
  const t = new Trial(course('Straight'), setup, true)
  t.advance(pop)
  assert.equal(t.rider.railTarget, undefined)
  const vy = t.rider.vy
  setup.radius = 1.25
  t.advance(neutral)
  assert.ok(t.rider.railTarget)
  assert.ok(t.rider.vy < vy)
  for (let i = 0; i < 90; i++) t.advance(neutral)
  assert.ok(t.rider.rail)
})

test('reach and attraction are independent and have no effect on the current controller', () => {
  const track = course('Straight')
  const setup = { ...defaults, offset: 1.4, radius: 2 }
  for (const [strength, radius, caught] of [
    [0.85, 2, true],
    [0, 2, false],
    [0.85, 1, false],
    [0.1, 2, false],
  ]) {
    const options = { ...setup, radius, strength }
    assert.equal(!!run(new Trial(track, options, true)).rider.rail, caught)
    assert.equal(run(new Trial(track, options, false)).firstCatch, undefined)
  }
  // Zero attraction still permits a direct physical catch.
  assert.ok(run(new Trial(track, { ...defaults, strength: 0, offset: 0 }, true)).rider.rail)
})

test('all layouts are rideable, including a transfer across two distinct rails', () => {
  // The 3A.14 layouts have their own cases in flow.test.mjs.
  for (const layout of layouts.slice(0, 4))
    for (const experimental of [false, true]) {
      const t = run(new Trial(course(layout), defaults, experimental), jump, 216)
      assert.deepEqual(t.catches, layout === 'Transfer' ? [0, 1] : [0])
      if (layout === 'Curved') assert.ok(t.rider.x > 1)
      if (layout === 'Sloped') assert.ok(t.rider.y > 0.8)
      assert.ok(t.rider.speed > 0)
    }
})

test('continuous guidance respects steering out, ignored rails and obstructions', () => {
  const track = course('Straight')
  for (const side of [-1, 1]) {
    const t = run(new Trial(track, { ...defaults, offset: 0.6 * side }, true), (i) => ({
      ...jump(i),
      turn: i > 0 && i <= 60 ? -side : 0,
    }))
    assert.deepEqual(t.catches, [])
    const exit = run(new Trial(track, defaults, true), jump, 70)
    exit.advance({ ...pop, turn: side })
    run(exit, () => neutral)
    assert.deepEqual(exit.catches, [0])
    assert.ok(!exit.rider.rail)
  }
  track.surfaces = new MeshSurfaces(new BoxGeometry(0.04, 4, 20).translate(0.3, 2, -5))
  const blocked = run(new Trial(track, defaults, true))
  assert.deepEqual(blocked.catches, [])
})

test('a charged preview uses the rider’s charge and cannot advance the live board', () => {
  // Flow jumps on the press, so charging applies to the release-to-jump rider.
  const t = new Trial(course('Straight'), { ...defaults, flow: false }, true)
  const r = t.rider
  const short = r.previewPop(t.track)
  run(t, () => ({ ...neutral, crouch: true }), 60)
  const before = [r.x, r.y, r.z, r.charge, r.speed]
  const tall = r.previewPop(t.track)
  assert.ok(tall.vy > short.vy)
  assert.deepEqual([r.x, r.y, r.z, r.charge, r.speed], before)
  assert.equal(r.air, 0)
})
