import test from 'node:test'
import assert from 'node:assert/strict'
import { BoxGeometry, Scene } from 'three'
import { Rider, step } from '../src/skate.ts'
import { Run } from '../src/run.ts'
import { Cable, findContact, planRail, pathOf } from '../src/rails.ts'
import { MeshSurfaces } from '../src/mesh.ts'
import { popSpeed } from '../src/motion.ts'
import { railFeedback } from '../src/rail-feedback.ts'
import {
  lineSpawn,
  cableSpawn,
  bowlSpawn,
  bridgeSpawn,
  rollSpawn,
  copingSpawn,
  boxSpawn,
} from '../src/course.ts'
import { Recording, replay } from '../src/replay.ts'

const flat = { height: () => 0, rails: [], boosts: [], halfLength: 100, halfWidth: 100 }
const idle = { turn: 0, push: 0, jump: false }
const ride = { ...idle, push: 1 }
const noop = () => {}
const events = (trace) => trace.events.filter((e) => e.event !== 'frame' && e.event !== 'scrape')
const catches = (trace) =>
  trace.events.filter((e) => e.event === 'catch').map((e) => [e.tick, e.rail])

function record(start, ticks, input) {
  const run = new Run(start, true)
  const trace = new Recording(run, 'fixture')
  for (let i = 0; i < ticks; i++) trace.tick(run, input(i, run.rider))
  return { run, trace }
}

const gap = [
  [
    'straight',
    () => ride,
    [
      [261, 4],
      [382, 5],
    ],
  ],
  [
    'short correction',
    (i) => ({ ...ride, turn: +(i >= 255 && i < 261) }),
    [
      [261, 4],
      [382, 5],
    ],
  ],
  [
    'countersteer',
    (i) => ({ ...ride, turn: i >= 247 && i < 259 ? (i < 253 ? 1 : -1) : 0 }),
    [
      [261, 4],
      [382, 5],
    ],
  ],
  ['held exit', (i) => ({ ...ride, turn: +(i >= 239 && i < 261) }), []],
  ['side pop', (i) => (i === 292 ? { ...ride, jump: true, turn: 1 } : ride), [[261, 4]]],
]
for (const [name, input, expected] of gap) {
  test('Rail gap replay • ' + name, () => {
    const { trace, run } = record(lineSpawn, 530, input)
    assert.deepEqual(catches(trace), expected)
    if (!expected.length) assert.ok(trace.events.some((e) => e.reason === 'steered away'))
    const tape = JSON.parse(JSON.stringify(trace.tape))
    for (const rate of [30, 60, 90, 144]) {
      const copy = replay(tape, rate, 'replay')
      assert.deepEqual(events(copy.trace), events(trace))
      assert.deepEqual(copy.trace.tape.changes, tape.changes)
      assert.equal(copy.run.score, run.score)
      assert.equal(copy.run.tricks.combo.pending, run.tricks.combo.pending)
      assert.equal(copy.run.rider.z, run.rider.z)
    }
  })
}

test('a correction in either direction can still become a deliberate exit', () => {
  for (const side of [-1, 1]) {
    const { trace } = record(lineSpawn, 310, (i) => ({
      ...ride,
      turn: i < 230 || i >= 250 ? 0 : i < 238 ? side : -side,
    }))
    assert.deepEqual(catches(trace), [])
    assert.equal(trace.events.find((e) => e.event === 'lost').tick, 249)
  }
})

test('committed countersteering turns on the first tick without carrying the old carve', () => {
  for (const side of [-1, 1]) {
    const rider = new Rider(flat, 0, 0)
    rider.speed = 8
    for (let i = 0; i < 60; i++) rider.tick(flat, { ...idle, turn: side }, noop)
    const start = rider.yaw
    rider.tick(flat, { ...idle, turn: -side }, noop)
    assert.ok((rider.yaw - start) * side < 0)
    assert.ok(Math.abs(rider.yaw - start) < 0.002)
  }
})

test('predictive and direct contact agree at mirrored crossings in either course order', () => {
  for (const side of [-1, 1])
    for (const angle of [0.3, 0.8, 1.2]) {
      const main = { x: side * 0.06, y: 0.75, start: -20, end: 10 }
      const p = (k) => ({ x: side * k * Math.sin(angle), y: 0.75, z: -3.74 - k * Math.cos(angle) })
      const other = { points: [p(-12), p(12)] }
      for (const rails of [
        [other, main],
        [main, other],
      ]) {
        const track = { ...flat, rails }
        const target = planRail(
          track,
          { x: 0, y: 0, z: 0 },
          0,
          popSpeed(0, false),
          -8,
          null,
          0,
          undefined,
          true,
        )
        assert.equal(target?.rail, main)
        const hit = findContact(
          track,
          { x: 0, y: 0.75, z: -3.74, yaw: 0, speed: 8, vy: -2 },
          'air',
          null,
        )
        assert.equal(hit?.rail, main)
      }
    }
})

test('parallel rails hold the selected side until contact and never snap through a wall', () => {
  for (const side of [-1, 1]) {
    const rails = [-0.4, 0.4].map((x) => ({ x, y: 0.75, start: -20, end: 10 }))
    const track = { ...flat, rails }
    const r = new Rider(track, side * 0.15, 0)
    r.speed = 8
    const chosen = rails.find((rail) => rail.x * side > 0)
    for (let i = 0; i < 90 && !r.rail; i++) {
      r.tick(track, { ...idle, jump: i === 0, turn: i < 5 ? -side : 0 }, noop)
      assert.equal(r.rail ?? r.railTarget?.rail, chosen)
    }
    assert.equal(r.rail, chosen)
    const wall = new MeshSurfaces(new BoxGeometry(0.04, 4, 12).translate(0, 2, -3))
    const blocked = { ...flat, rails: [chosen], surfaces: wall }
    assert.equal(
      planRail(
        blocked,
        { x: -side * 0.32, y: 0, z: 0 },
        0,
        popSpeed(0, false),
        -8,
        null,
        0,
        undefined,
        true,
      ),
      undefined,
    )
  }
})

test('a moving cable forecast leaves the live curve intact and reduces lateral error', () => {
  for (const velocity of [-4, -3, -2, 2, 3, 4]) {
    const c = new Cable({ x: 0, y: 0.85, z: 5 }, { x: 0, y: 0.85, z: -12 }, 0.1, 12)
    c.velocity = velocity
    const path = pathOf(c)
    const future = c.forecast(0.25, step)
    assert.notEqual(future.offset, 0)
    assert.equal(pathOf(c), path)
    assert.equal(c.velocity, velocity)
    assert.equal(c.offset, 0)
    const track = { ...flat, rails: [c] },
      r = new Rider(track, 0, 0)
    r.speed = 8
    for (let i = 0; i < 100 && !r.rail; i++) {
      c.advance(step)
      r.tick(track, { ...idle, jump: i === 0 }, noop)
    }
    assert.equal(r.rail, c)
    assert.ok(Math.abs(r.railOffset.x) < 0.13)
  }
})

test('marker and sparks confirm contact on its first frame, never on a missed plan', () => {
  for (const [name, input] of [gap[0], gap[3]]) {
    const run = new Run(lineSpawn, true)
    const trace = new Recording(run, 'test')
    const scene = new Scene()
    const draw = railFeedback(scene)
    const [ring, sparks] = scene.children
    for (let i = 0; i < 280; i++) {
      trace.tick(run, input(i))
      const r = run.rider
      draw(r)
      trace.frame(run, false)
      if (r.railTarget) assert.equal(ring.material.color.getHex(), 0x43fff2)
      assert.equal(sparks.visible, !!r.rail)
      if (r.railAge === 0 && r.rail) {
        assert.ok(ring.visible)
        assert.equal(ring.material.color.getHex(), 0xffec8a)
        trace.frame(run, true)
      }
      if (!r.rail && !r.railTarget) assert.equal(ring.visible, false)
      assert.ok(r.railBlend >= r.settle(0.25))
    }
    const cues = trace.events.filter((e) => ['frame', 'scrape'].includes(e.event))
    assert.deepEqual(
      cues.map((e) => e.tick),
      name === 'straight' ? [261, 261] : [],
    )
  }
})

test('practice starts replay the same takeoffs, landings and score at different render rates', () => {
  for (const start of [
    lineSpawn,
    rollSpawn,
    bridgeSpawn,
    bowlSpawn,
    copingSpawn,
    cableSpawn,
    boxSpawn,
  ]) {
    for (const touch of [true, false]) {
      const { trace, run } = record(start, 660, (i) =>
        touch ? { ...idle, push: +(i === 0), cruise: true } : ride,
      )
      for (const hz of [30, 90]) {
        const copy = replay(trace.tape, hz, 'test')
        assert.deepEqual(events(copy.trace), events(trace))
        for (const key of ['x', 'y', 'z', 'yaw', 'speed', 'vy'])
          assert.equal(copy.run.rider[key], run.rider[key])
        assert.equal(copy.run.score, run.score)
        assert.equal(copy.run.tricks.combo.pending, run.tricks.combo.pending)
      }
    }
  }
})
