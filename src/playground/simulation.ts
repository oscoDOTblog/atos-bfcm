import { Rider, step, type Controls, type Course, type RailAssist } from '../skate.ts'
import type { Rail } from '../rails.ts'

export const layouts = ['Straight', 'Curved', 'Sloped', 'Transfer'] as const
export type Layout = (typeof layouts)[number]
export interface Setup extends RailAssist {
  speed: number
  offset: number
}
export const defaults: Setup = { speed: 8, offset: 0.6, radius: 1.25, strength: 0.85 }
export function course(layout: Layout): Course {
  const start = { x: 0, y: 0.75, z: -1.6 }
  const rails: Rail[] = []
  if (layout === 'Curved') {
    const points = [start]
    for (let i = 0; i <= 28; i++) {
      const a = (i * Math.PI) / 56
      points.push({ x: 8 * (1 - Math.cos(a)), z: -4.8 - 8 * Math.sin(a), y: 0.75 })
    }
    rails.push({ points })
  } else if (layout === 'Sloped') {
    rails.push({
      points: [start, { x: 0, y: 0.75, z: -5 }, { x: 0, y: 1.9, z: -10 }, { x: 0, y: 0.55, z: -17 }],
    })
  } else if (layout === 'Transfer') {
    rails.push(
      { points: [start, { x: 0, y: 0.75, z: -7 }] },
      {
        points: [
          { x: 0.55, y: 0.7, z: -8.5 },
          { x: 0.55, y: 0.7, z: -16 },
        ],
      },
    )
  } else rails.push({ points: [start, { x: 0, y: 0.75, z: -16 }] })
  return { height: () => 0, halfWidth: 24, halfLength: 32, rails, boosts: [] }
}

export const neutral: Controls = { push: 0, turn: 0, jump: false }
export const correction = (tick: number): Controls => ({
  push: 0,
  jump: tick === 0,
  turn: tick > 0 && tick <= 12 ? -1 : 0,
})

export class Trial {
  readonly rider: Rider
  readonly track: Course
  catches: number[] = []
  firstCatch: number | undefined
  lastRelease: number | undefined
  tick = 0

  constructor(track: Course, setup: Setup, experimental: boolean) {
    this.track = track
    this.rider = new Rider(track, setup.offset, 0)
    this.rider.speed = setup.speed
    if (experimental) this.rider.assist = setup
  }
  advance(input: Controls) {
    const r = this.rider
    const previous = r.rail
    r.tick(this.track, input, () => {})
    if (previous !== r.rail) {
      if (previous) this.lastRelease = this.tick
      if (r.rail) {
        this.firstCatch ??= this.tick
        this.catches.push(this.track.rails.indexOf(r.rail))
      }
    }
    this.tick++
  }
  get state() {
    const r = this.rider
    if (r.rail) return 'Grinding'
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
