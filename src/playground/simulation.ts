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
  'Sandbox',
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
  // Riding never runs out of lane, so the playground does not stop the run.
  endless: boolean
  // The ground is shaped, so the view draws the height field.
  terrain: boolean
  // Rails that sound and spark like a concrete edge instead of steel.
  concrete: Set<Rail>
}

// Presentation cues raised by the simulation, drained by the page.
export type Cue =
  | { kind: 'land'; impact: number; clean: boolean }
  | { kind: 'catch'; concrete: boolean }
  | { kind: 'boost' }
  | { kind: 'revert' }

// 3A.16 sandbox. Full-width quarter pipes close both ends of the plaza.
const qp = { radius: 3.5, height: 2, start: 22 }
const qpReach = Math.sqrt(qp.radius ** 2 - (qp.radius - qp.height) ** 2)
function quarter(d: number) {
  if (d <= 0) return 0
  if (d >= qpReach) return qp.height
  return qp.radius - Math.sqrt(qp.radius ** 2 - d * d)
}
// A 1.6 m bowl with a 2.5 m flat bottom and 65° walls at the rim.
export const bowl = { x: -7, z: 9, radius: 5, floor: 2.5, depth: 1.6 }
const bowlCurve = 2.753
export const ledges = [-11, 0, 11].flatMap((z) => [-15, 15].map((x) => ({ x, z })))
export const platform = { minX: 3, maxX: 10, minZ: -18, maxZ: -10, height: 1.2, ramp: 3.5 }
export function sandboxHeight(x: number, z: number) {
  const r = Math.hypot(x - bowl.x, z - bowl.z)
  if (r < bowl.radius) {
    const t = Math.max(0, r - bowl.floor)
    return -bowl.depth + bowlCurve - Math.sqrt(bowlCurve ** 2 - t * t)
  }
  let h = Math.max(quarter(-z - qp.start), quarter(z - qp.start))
  // Funbox in the start lane: 2 m ramps either side of a 2 m deck.
  if (Math.abs(x) <= 2.5) h = Math.max(h, 0.6 * clamp(Math.min(-z - 5, 11 + z) / 2))
  const p = platform
  if (x >= p.minX && x <= p.maxX && z >= p.minZ) {
    if (z <= p.maxZ) h = Math.max(h, p.height)
    else if (z < p.maxZ + p.ramp) h = Math.max(h, (p.height * (p.maxZ + p.ramp - z)) / p.ramp)
  }
  // Pyramid with a 3 m top and 2.5 m ramps.
  const d = Math.max(Math.abs(x - 8), Math.abs(z - 9))
  if (d < 4) h = Math.max(h, 0.9 * clamp((4 - d) / 2.5))
  for (const l of ledges)
    if (Math.abs(x - l.x) <= 1.55 && Math.abs(z - l.z) <= 3.55) h = Math.max(h, 0.43)
  return h
}
const clamp = (v: number) => Math.min(1, Math.max(0, v))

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
  const concrete = new Set<Rail>()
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
  } else if (layout === 'Sandbox') {
    rails.push(
      // Hubba beside the platform ramp, continuing along its edge.
      {
        points: [
          { x: 10.7, y: 1.75, z: -17.5 },
          { x: 10.7, y: 1.75, z: -10 },
          { x: 10.7, y: 0.55, z: -6.5 },
        ],
      },
      { points: line([-5, -3], [-5, -17]).map((p) => ({ ...p, y: 0.6 })) },
      {
        points: arc(bowl.x, bowl.z, 6.2, -0.15 * Math.PI, -0.85 * Math.PI).map((p) => ({
          ...p,
          y: 0.6,
        })),
      },
    )
    // Grindable inner edges of the ledges.
    for (const l of ledges) {
      const edge = {
        points: [
          { x: l.x - Math.sign(l.x) * 1.55, y: 0.43, z: l.z - 3.4 },
          { x: l.x - Math.sign(l.x) * 1.55, y: 0.43, z: l.z + 3.4 },
        ],
      }
      rails.push(edge)
      concrete.add(edge)
    }
  } else rails.push({ points: [start, { x: 0, y, z: -16 }] })
  const sandbox = layout === 'Sandbox'
  const height = (x: number, z: number) => {
    if (sandbox) return sandboxHeight(x, z)
    for (const d of decks)
      if (Math.abs(x - d.x) <= d.width / 2 && Math.abs(z - d.z) <= d.depth / 2) return d.height
    return 0
  }
  return {
    layout,
    decks,
    loop: layout === 'Flow circuit',
    endless: layout === 'Flow circuit' || sandbox,
    terrain: sandbox,
    concrete,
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
  // Landings of at least 0.3 s with no twist to correct and a soft impact.
  clean = 0
  cues: Cue[] = []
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
    const flight = r.air,
      boosts = r.boosts,
      reverts = r.reverts
    r.tick(this.track, input, () => {})
    if (r.boosts > boosts) this.cues.push({ kind: 'boost' })
    if (r.reverts > reverts) this.cues.push({ kind: 'revert' })
    if (flight && !r.air) {
      if (r.rail) this.cues.push({ kind: 'catch', concrete: this.track.concrete.has(r.rail) })
      else {
        const clean = flight >= 0.3 && !r.landingTwist && r.compression < 0.75
        if (clean) this.clean++
        this.cues.push({ kind: 'land', impact: r.compression, clean })
      }
    }
    if (this.cues.length > 32) this.cues.splice(0, this.cues.length - 32)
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
      push: rolling && r.speed < 9 ? 1 : 0,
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
