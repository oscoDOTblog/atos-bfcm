import test from 'node:test'
import assert from 'node:assert/strict'
import { Rider, step } from '../src/skate.ts'
import { Run } from '../src/run.ts'
import { pier, tokens } from '../src/course.ts'

const idle = { turn: 0, push: 0, jump: false }
const ride = { ...idle, push: 1 }
const flat = { height: () => 0, halfWidth: 30, halfLength: 45, rails: [], boosts: [] }

test('boosted centre line launches, collects and lands', () => {
  const game = new Run()
  let speed = 0
  for (let i = 0; i < 3 / step && game.rider.y < 3; i++) {
    game.tick(ride)
    speed = Math.max(speed, game.rider.speed)
  }
  assert.equal(speed, 20)
  assert.equal(game.rider.move, '360 flip')
  assert.ok(game.rider.y > 3)
  for (let i = 0; i < 2 / step && game.rider.air; i++) game.tick(ride)
  assert.equal(game.rider.y, 0)
  assert.equal(game.collected.size, 3)
  assert.match(game.last, /360 flip/)
})
test('buffered jump cannot launch again at the apex', () => {
  const r = new Rider(flat, 0, 0)
  r.speed = 8
  const awards = []
  for (let i = 0; i < 110; i++)
    r.tick(flat, { ...ride, jump: i === 0 || i === 40 }, (name) => awards.push(name))
  assert.deepEqual(awards, ['Kickflip'])
  assert.equal(r.y, 0)
})
test('trajectory assists a near miss and allows a jump out of a slide', () => {
  const rail = { x: 1, y: 0.8, start: -19, end: -3 }
  const track = { ...flat, rails: [rail] }
  const r = new Rider(track, 0, 0)
  // The 0.8 m rail starts beyond the apex of a tap. Charge before approaching.
  for (let i = 0; i < 0.5 / step; i++) r.tick(track, { ...idle, crouch: true }, () => {})
  r.speed = 10
  const moves = []
  for (let i = 0; i < 120; i++)
    r.tick(track, { ...ride, jump: i === 0 }, (name) => moves.push(name))
  assert.equal(r.rail, rail)
  assert.equal(r.x, 1)
  assert.ok(moves.includes('Boardslide'))
  r.tick(track, { ...ride, jump: true }, () => {})
  assert.equal(r.rail, null)
  assert.ok(r.y > rail.y)
})
test('one reward per chip, multiplier capped, chain expires, set resets', () => {
  const game = new Run()
  for (const [x, z] of tokens) {
    game.rider = new Rider(pier, x, z)
    game.tick(idle)
    const score = game.score
    if (!game.laps) {
      game.tick(idle)
      assert.equal(game.score, score)
    }
  }
  assert.equal(game.laps, 1)
  assert.equal(game.collected.size, 0)
  assert.equal(game.combo, 8)
  for (let i = 0; i < 330; i++) game.tick(idle)
  assert.equal(game.combo, 0)
})
test('timed run starts on input and locks at 90 seconds', () => {
  const game = new Run()
  game.timed = true
  for (let i = 0; i < 100; i++) game.tick(idle)
  assert.equal(game.remaining, 90)
  for (let i = 0; i < 90 / step; i++) game.tick(ride)
  assert.equal(game.finished, true)
  const snapshot = JSON.stringify(game)
  game.tick(ride)
  assert.equal(JSON.stringify(game), snapshot)
})
test('turns and rebounds stay inside the playable surface', () => {
  const game = new Run()
  for (let i = 0; i < 12000; i++) {
    game.tick({ ...ride, turn: Math.sin(i / 240), jump: i % 181 === 0 })
    const r = game.rider
    assert.ok(Math.abs(r.x) <= pier.halfWidth && Math.abs(r.z) <= pier.halfLength)
    assert.ok(r.y >= pier.height(r.x, r.z) - 0.001)
  }
})
test('straight approach pops onto the rail, slides and dismounts', () => {
  const r = new Rider(pier, -9, 10)
  const moves = []
  for (let i = 0; i < 5 / step && r.z >= -5; i++) r.tick(pier, ride, (name) => moves.push(name))
  assert.ok(moves.includes('Boardslide'))
  assert.equal(r.rail, null)
  assert.ok(r.z < -5)
})
