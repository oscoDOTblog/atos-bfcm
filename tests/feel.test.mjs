import test from 'node:test'
import assert from 'node:assert/strict'
import { Trial, course, defaults, neutral } from '../src/playground/simulation.ts'

const pop = { ...neutral, jump: true }
function ride(t, count, input) {
  for (let i = 0; i < count; i++) t.advance(input(i, t))
  return t
}
const kinds = (t) => t.cues.map((c) => c.kind)

test('a square flat landing is clean and a crooked one is not', () => {
  const flat = ride(new Trial(course('Straight'), { ...defaults, offset: -5 }, true), 150, (i) =>
    i === 0 ? pop : neutral,
  )
  assert.equal(flat.clean, 1)
  assert.deepEqual(flat.cues, [{ kind: 'land', impact: flat.cues[0].impact, clean: true }])
  // A brief spin leaves the board crooked at touchdown.
  const crooked = ride(
    new Trial(course('Straight'), { ...defaults, offset: -5 }, true),
    150,
    (i) => (i === 0 ? pop : { ...neutral, spin: i > 5 && i < 25 }),
  )
  assert.equal(crooked.clean, 0)
  assert.equal(crooked.cues.filter((c) => c.kind === 'land').length, 1)
})

test('catches report whether the rail is steel or a concrete ledge', () => {
  const steel = ride(new Trial(course('Straight'), defaults, true), 80, (i) =>
    i === 0 ? pop : neutral,
  )
  assert.deepEqual(steel.cues[0], { kind: 'catch', concrete: false })
  const sandbox = course('Sandbox')
  const t = new Trial(sandbox, { ...defaults, offset: 11, speed: 5 }, true)
  t.rider.z = -11
  t.rider.yaw = Math.PI / 2
  ride(t, 90, (i) => (i === 0 ? pop : neutral))
  assert.deepEqual(t.cues[0], { kind: 'catch', concrete: true })
})

test('boosts and reverts raise their own cues', () => {
  const circuit = new Trial(course('Flow circuit'), defaults, true)
  ride(circuit, 1200, (i, t) => t.line())
  assert.ok(kinds(circuit).includes('boost'))
  const sandbox = course('Sandbox')
  const t = new Trial(sandbox, { ...defaults, speed: 7 }, true)
  t.rider.z = -14
  ride(t, 420, () => neutral)
  assert.ok(kinds(t).includes('revert'))
})

test('undrained cues stay bounded', () => {
  const t = ride(new Trial(course('Flow circuit'), defaults, true), 120 * 120, (i, trial) =>
    trial.line(),
  )
  assert.ok(t.cues.length <= 32)
})
