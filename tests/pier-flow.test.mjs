import test from 'node:test'
import assert from 'node:assert/strict'
import { Run } from '../src/run.ts'
import { step } from '../src/skate.ts'
import {
  spawn,
  lineSpawn,
  rollSpawn,
  bridgeSpawn,
  bowlSpawn,
  copingSpawn,
  cableSpawn,
  boxSpawn,
  wallSpawn,
} from '../src/course.ts'

const starts = {
  spawn,
  lineSpawn,
  rollSpawn,
  bridgeSpawn,
  bowlSpawn,
  copingSpawn,
  cableSpawn,
  boxSpawn,
  wallSpawn,
}
const ride = { turn: 0, push: 1, jump: false }

test('the pier rider stays classic unless Flow is chosen', () => {
  assert.equal(new Run().rider.assist, undefined)
  assert.equal(new Run(lineSpawn, true).rider.assist, undefined)
  const run = new Run(lineSpawn, false, true)
  assert.equal(run.rider.assist?.flow, true)
  run.recover()
  assert.equal(run.rider.assist?.flow, true, 'recovery keeps the Flow rider')
})

test('held Ride takes the same rail lines with and without Flow', () => {
  for (const start of [lineSpawn, rollSpawn, copingSpawn, cableSpawn]) {
    const lines = [false, true].map((flow) => {
      const run = new Run(start, false, flow)
      const seen = []
      let previous = null,
        linked = false
      for (let i = 0; i < 8 / step; i++) {
        run.tick(ride)
        const rail = run.rider.rail
        if (rail && rail !== previous) seen.push(run.railIndex(rail))
        previous = rail
        linked ||= run.linkedCables
      }
      return { seen, linked }
    })
    assert.deepEqual(lines[1], lines[0], JSON.stringify(start))
    assert.ok(lines[0].seen.length >= 2)
  }
})

test('twenty seconds of weaving and popping from every start never needs a recovery', () => {
  for (const [name, start] of Object.entries(starts)) {
    const run = new Run(start, false, true)
    const rider = run.rider
    for (let i = 0; i < 20 / step; i++)
      run.tick({ turn: Math.sin(i / 170) * 0.6, push: 1, jump: i % 240 === 200 })
    assert.equal(run.rider, rider, name)
    assert.ok(
      run.cues.list.some((c) => c.kind === 'land'),
      name,
    )
  }
})
