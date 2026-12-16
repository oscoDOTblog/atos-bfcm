import { Rider, step, type Controls, type Course, type RailAssist } from '../skate.ts'
import type { Rail } from '../rails.ts'

export const layouts = [
  'Straight',
  'Curved',
  'Sloped',
  'Transfer',
  'Parallel',
  'Staircase',
  'Fork',
  'Spiral',
  'Flow circuit',
] as const
export type Layout = (typeof layouts)[number]
export interface Setup extends RailAssist {
  speed: number
  offset: number
}
export const defaults: Setup = { speed: 8, offset: 0.6, radius: 1.25, strength: 0.85, flow: true }
// A raised start deck, drawn by the view and used as ground height.
export interface Deck {
  x: number
  z: number
  width: number
  depth: number
  height: number
}
export interface Track extends Course {
  layout: Layout
  decks: Deck[]
  // A closed circuit has no end of lane. The first rail marks each lap.
  loop: boolean
}

type Point = { x: number; y: number; z: number }
const y = 0.75
const line = (...points: [number, number][]) => points.map(([x, z]) => ({ x, y, z }))
// Sample a horizontal arc around (cx, cz) from angle a to b. Angles follow
// x = cx + r cos(a), z = cz - r sin(a), so increasing a turns left from -Z.
function arc(cx: number, cz: number, r: number, a: number, b: number, from = 0): Point[] {
  const count = Math.max(2, Math.ceil(Math.abs(b - a) / 0.1))
  return Array.from({ length: count + 1 - from }, (_, i) => {
    const t = a + ((b - a) * (i + from)) / count
    return { x: cx + r * Math.cos(t), y, z: cz - r * Math.sin(t) }
  })
}

export function course(layout: Layout): Track {
  const start = { x: 0, y, z: -1.6 }
  const rails: Rail[] = []
  const decks: Deck[] = []
  if (layout === 'Curved') {
    const points = [start]
    for (let i = 0; i <= 28; i++) {
      const a = (i * Math.PI) / 56
      points.push({ x: 8 * (1 - Math.cos(a)), z: -4.8 - 8 * Math.sin(a), y })
    }
    rails.push({ points })
  } else if (layout === 'Sloped') {
    rails.push({
      points: [start, { x: 0, y, z: -5 }, { x: 0, y: 1.9, z: -10 }, { x: 0, y: 0.55, z: -17 }],
    })
  } else if (layout === 'Transfer') {
    rails.push(
      { points: [start, { x: 0, y, z: -7 }] },
      {
        points: [
          { x: 0.55, y: 0.7, z: -8.5 },
          { x: 0.55, y: 0.7, z: -16 },
        ],
      },
    )
  } else if (layout === 'Parallel') {
    // Pop sideways with A or D to switch lanes.
    for (const x of [0, -1.8, 1.8]) rails.push({ points: line([x, -1.6], [x, -26]) })
  } else if (layout === 'Staircase') {
    // Roll off the deck onto three descending rails. Each end drops onto the next.
    decks.push({ x: 0, z: 1, width: 4, depth: 4, height: 2.6 })
    for (const [top, bottom, from, to] of [
      [2.35, 1.85, -1.5, -8],
      [1.55, 1.05, -9.8, -16.3],
      [0.8, 0.45, -18.1, -24.6],
    ])
      rails.push({
        points: [
          { x: 0, y: top, z: from },
          { x: 0, y: bottom, z: to },
        ],
      })
  } else if (layout === 'Fork') {
    // One trunk splits three ways at the node. A, neutral or D chooses.
    rails.push(
      { points: line([0, -1.6], [0, -7]) },
      { points: line([0, -7], [0, -17]) },
      { points: arc(-10, -7, 10, 0, Math.PI / 4) },
      { points: arc(10, -7, 10, Math.PI, (3 * Math.PI) / 4) },
    )
  } else if (layout === 'Spiral') {
    // Nearly two turns, tightening from 9 m to 3 m.
    const turns = 1.75,
      points: Point[] = []
    for (let a = 0; a <= turns * Math.PI * 2 + 1e-9; a += 0.1) {
      const r = 9 - (6 * a) / (turns * Math.PI * 2)
      points.push({ x: -9 + r * Math.cos(a), y, z: -1.6 - r * Math.sin(a) })
    }
    rails.push({ points })
  } else if (layout === 'Flow circuit') {
    // A 90 m loop of rails. The fork at (0, -11) offers a left-hand shortcut
    // that merges back at (-12, -11). Two short gaps carry rail-end launches.
    rails.push(
      { points: line([0, -1.6], [0, -11]) },
      {
        points: [
          ...line([0, -11], [0, -20]),
          ...arc(-6, -20, 6, 0, Math.PI, 1),
          ...line([-12, -11]),
        ],
      },
      { points: arc(-6, -11, 6, 0, Math.PI) },
      { points: line([-12, -11], [-12, -1]) },
      {
        points: [
          ...line([-12, 0.5], [-12, 8]),
          ...arc(-6, 8, 6, Math.PI, 2 * Math.PI, 1),
          ...line([0, -0.6]),
        ],
      },
    )
  } else rails.push({ points: [start, { x: 0, y, z: -16 }] })
  const height = (x: number, z: number) => {
    for (const d of decks)
      if (Math.abs(x - d.x) <= d.width / 2 && Math.abs(z - d.z) <= d.depth / 2) return d.height
    return 0
  }
  return {
    layout,
    decks,
    loop: layout === 'Flow circuit',
    height,
    halfWidth: 24,
    halfLength: 32,
    rails,
    boosts: [],
  }
}

export const neutral: Controls = { push: 0, turn: 0, jump: false }
export const correction = (tick: number): Controls => ({
  push: 0,
  jump: tick === 0,
  turn: tick > 0 && tick <= 12 ? -1 : 0,
})

export class Trial {
  readonly rider: Rider
  readonly track: Track
  catches: number[] = []
  firstCatch: number | undefined
  lastRelease: number | undefined
  tick = 0
  // Entries onto the first rail after the opening catch.
  laps = 0
  // Ticks spent rolling on the ground since the first catch.
  grounded = 0
  private pulsed = false

  constructor(track: Track, setup: Setup, experimental: boolean) {
    this.track = track
    this.rider = new Rider(track, setup.offset, 0)
    this.rider.speed = setup.speed
    if (experimental) this.rider.assist = setup
  }
  advance(input: Controls) {
    const r = this.rider
    const previous = r.rail
    r.tick(this.track, input, () => {})
    // Flow grinds on a square stance. Broadside slides keep the higher drag.
    if (r.assist?.flow) r.grinding = r.railStance === '50-50'
    if (previous !== r.rail) {
      if (previous) this.lastRelease = this.tick
      if (r.rail) {
        if (this.firstCatch !== undefined && r.rail === this.track.rails[0]) this.laps++
        this.firstCatch ??= this.tick
        this.catches.push(this.track.rails.indexOf(r.rail))
      }
    }
    if (this.firstCatch !== undefined && !r.rail && !r.air) this.grounded++
    this.tick++
  }
  // Ride line: jump on at the start, pop in every boost window and,
  // on the circuit, take the shortcut on alternate laps.
  line(): Controls {
    const r = this.rider
    const boost = r.boosting && !this.pulsed
    this.pulsed = r.boosting
    const shortcut = this.track.loop && this.laps % 2 === 1 && r.rail === this.track.rails[0]
    const rolling = !r.rail && !r.air && this.tick > 0
    return {
      push: rolling ? 1 : 0,
      turn: shortcut ? -1 : 0,
      jump: this.tick === 0 || boost,
    }
  }
  get state() {
    const r = this.rider
    if (r.rail) return r.boosting ? 'Boost window' : 'Grinding'
    if (r.declinedRail) return 'Opted out'
    if (r.railTarget) return 'Targeting'
    if (r.air) return 'Airborne'
    return this.tick ? 'Rolling' : 'Ready'
  }
  get result() {
    if (this.firstCatch !== undefined)
      return 'Caught · ' + Math.round(this.firstCatch * step * 1000) + ' ms'
    return this.tick >= 100 ? 'Missed' : '—'
  }
}
