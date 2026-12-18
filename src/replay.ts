// Imported only by the development lab and Node tests. Tick zero is the
// first update of a fresh run, including any time spent at the start.
import { Run } from './run.ts'
import { step, type Controls } from './skate.ts'

export interface Tape {
  build: string
  course: 'Sunset Pier'
  start: Run['start'] & { y: number }
  tricks: boolean
  timed: boolean
  // Original mode rolls its tricks from this seed.
  original?: number
  intended?: number[]
  ticks: number
  changes: { tick: number; input: Controls }[]
}

type Event = {
  tick: number
  event: string
  rail: number
  speed: number
  offsetMeters?: number
  reason?: string
}

export class Recording {
  tape: Tape
  events: Event[] = []
  private last = ''
  private target = -1
  private rail = -1
  private visible = false
  private audible = false
  private airborne = false
  private declined = false

  constructor(run: Run, build: string) {
    this.tape = {
      build,
      course: 'Sunset Pier',
      start: { ...run.start, y: run.rider.y },
      tricks: !!run.tricks,
      timed: run.timed,
      original: run.original?.seed,
      ticks: 0,
      changes: [],
    }
  }

  tick(run: Run, input: Controls) {
    const tick = this.tape.ticks++
    const key = JSON.stringify(input)
    if (key !== this.last) {
      this.tape.changes.push({ tick, input: { ...input } })
      this.last = key
    }
    run.tick(input)
    const r = run.rider
    const rail = run.railIndex(r.rail)
    const target = run.railIndex(r.railTarget?.rail)
    const speed = r.speed
    if (this.rail !== rail) {
      if (this.rail >= 0) this.events.push({ tick, event: 'exit', rail: this.rail, speed })
      if (rail >= 0) {
        const { x, z } = r.railOffset
        this.events.push({ tick, event: 'catch', rail, speed, offsetMeters: Math.hypot(x, z) })
      }
      this.visible = this.audible = false
    }
    if (target !== this.target && target >= 0)
      this.events.push({ tick, event: 'aim', rail: target, speed })
    if (this.target >= 0 && target < 0 && rail < 0)
      this.events.push({
        tick,
        event: 'lost',
        rail: this.target,
        speed,
        reason: r.declinedRail ? 'steered away' : r.wallTime ? 'wallplant' : 'path no longer valid',
      })
    if (this.airborne && !r.air && !r.rail)
      this.events.push({
        tick,
        event: 'land',
        rail,
        speed,
        reason: this.declined || r.declinedRail ? 'steered away' : 'no rail contact',
      })
    this.rail = rail
    this.target = target
    this.airborne = !!r.air
    this.declined = r.declinedRail
  }

  // A render can contain multiple simulation steps. Record the frame on
  // which the host submits the catch cue and starts audio separately.
  frame(run: Run, scrape: boolean) {
    if (this.rail < 0) return
    const info = { tick: this.tape.ticks - 1, rail: this.rail, speed: run.rider.speed }
    if (!this.visible) this.events.push({ ...info, event: 'frame' })
    if (!this.audible && scrape) this.events.push({ ...info, event: 'scrape' })
    this.visible = true
    this.audible ||= scrape
  }
}

export function playback(tape: Tape) {
  let index = 0
  return (tick: number) => {
    if (tick >= tape.ticks) return
    while (tape.changes[index + 1]?.tick <= tick) index++
    return tape.changes[index].input
  }
}

export function replay(tape: Tape, hz: number, build: string) {
  if (!(hz > 0 && hz <= 1000)) throw new RangeError('Invalid render rate')
  const run = new Run(tape.start, tape.tricks, false, tape.original !== undefined, tape.original)
  run.timed = tape.timed
  const trace = new Recording(run, build)
  const input = playback(tape)
  for (let frame = 1; trace.tape.ticks < tape.ticks; frame++) {
    const end = Math.min(tape.ticks, Math.floor(frame / (hz * step) + 1e-8))
    while (trace.tape.ticks < end) trace.tick(run, input(trace.tape.ticks)!)
    trace.frame(run, false)
  }
  return { run, trace }
}
