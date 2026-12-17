// Goals for the Dockyard: eight skill challenges, a 13-gate time trial and a
// 60-second points run. Rules and times follow the reference. No rendering.
import type { Rider } from './skate.ts'
import type { OriginalSession } from './original.ts'
import { Cable, type Rail } from './rails.ts'
import type { Vec } from './vert.ts'

export const challenges = [
  { id: 'flagRun', of: 5, text: 'Grind five strings of flags in a row' },
  { id: 'craneArm', of: 1, text: 'Grind the crane’s arm' },
  { id: 'globeArc', of: 1, text: 'Grind the arc over the globe' },
  { id: 'casperSpin', of: 3000, text: 'Spin 3,000° in one casper or primo on the teal bump' },
  { id: 'doubleBackflip', of: 1, text: 'Double backflip off the waterfall' },
  { id: 'noseManualGrind', of: 1, text: 'Nose manual, then jump into a grind' },
  { id: 'copingGrind', of: 1, text: 'Grind 30 meters of coping in one go' },
  { id: 'ballGoal', of: 1, text: 'Score a goal with the ball' },
] as const
export type ChallengeId = (typeof challenges)[number]['id']
export type Progress = Partial<Record<ChallengeId, number>>

export interface Frame {
  rider: Rider
  session: OriginalSession
  goals: number
  onDrop: boolean
}

// Watches one ride. Each challenge keeps its best result and never goes down.
export class Challenges {
  have: Progress
  // Finished since the last look, for the banner.
  fresh: ChallengeId[] = []
  private strings = new Set<Rail>()
  private fromDrop = false
  private nose = false
  private nosePops = 0
  private popped = false
  private rail: Rail | null = null
  private distance = 0
  private last = { x: 0, y: 0, z: 0 }
  constructor(have: Progress = {}) {
    this.have = { ...have }
  }
  get done() {
    return challenges.filter((c) => (this.have[c.id] ?? 0) >= c.of).length
  }
  private reach(id: ChallengeId, value: number) {
    const { of } = challenges.find((c) => c.id === id)!
    const before = this.have[id] ?? 0,
      now = Math.min(of, Math.floor(value))
    if (now <= before) return
    this.have[id] = now
    if (now >= of) this.fresh.push(id)
  }
  // A new rider starts with nothing in progress.
  reset() {
    this.strings.clear()
    this.fromDrop = this.nose = this.popped = false
    this.rail = null
  }
  tick({ rider: r, session, goals, onDrop }: Frame) {
    const rail = r.rail
    if (rail instanceof Cable) this.strings.add(rail)
    else if (rail || !r.air) this.strings.clear()
    this.reach('flagRun', this.strings.size)
    const name = rail && 'name' in rail ? rail.name : ''
    if (name === 'crane') this.reach('craneArm', 1)
    if (name === 'globe') this.reach('globeArc', 1)
    if (r.box?.state === 'slide') this.reach('casperSpin', r.box.spun)
    if (!r.air) this.fromDrop = onDrop
    if (this.fromDrop && session.somersault('Backflip') >= 2) this.reach('doubleBackflip', 1)
    // The manual has to lead straight into the jump that finds the rail.
    if (session.balancing === 'Nose manual') {
      this.nose = true
      this.nosePops = r.pops
      this.popped = false
    } else {
      if (this.nose && r.pops > this.nosePops) this.popped = true
      this.nose = false
      if (this.popped && rail) this.reach('noseManualGrind', 1)
      if (!r.air) this.popped = false
    }
    if (rail !== this.rail) this.distance = 0
    else if (rail)
      this.distance += Math.hypot(r.x - this.last.x, r.y - this.last.y, r.z - this.last.z)
    this.rail = rail
    this.last = { x: r.x, y: r.y, z: r.z }
    if (rail && 'coping' in rail && rail.coping && this.distance >= 30) this.reach('copingGrind', 1)
    this.reach('ballGoal', goals)
  }
}

export interface Gate extends Vec {
  yaw: number
  time: number
  boost?: boolean
}
export interface Race {
  kind: 'gates' | 'points'
  name: string
  start: { x: number; z: number; yaw: number }
  gates: Gate[]
  seconds: number
  target: number
}
export const gateRadius = 2.25
const gate = (x: number, z: number, yaw: number, time: number, floor = 0, boost = true) => ({
  x,
  y: floor + 1.2,
  z,
  yaw: (yaw * Math.PI) / 180,
  time,
  boost,
})
export const gateRun: Race = {
  kind: 'gates',
  name: 'gates',
  start: { x: -2, z: 62, yaw: 0 },
  seconds: 0,
  target: 0,
  gates: [
    gate(-3, 36, 0, 12),
    gate(-16, 46, -90, 12),
    gate(-30, 28, 0, 13),
    gate(-30, -20, 0, 12),
    gate(-20, -40, 40, 12),
    gate(4, -43, 95, 12),
    gate(22, -58, 110, 12, 0, false),
    gate(37, -64, 120, 12, 0, false),
    gate(40, -38, 180, 16, 7.7),
    gate(35, -10, 180, 12, 10),
    gate(34, 18, 180, 13),
    gate(20, 44, -110, 12),
    gate(-2, 56, -90, 12),
  ],
}
export const pointsRun: Race = {
  kind: 'points',
  name: 'points',
  start: { x: -30, z: 62, yaw: 0 },
  seconds: 60,
  target: 10000,
  gates: [],
}

const lead = 0.91,
  ready = 3.91,
  linger = 3.5

// Countdown, run, result. Each gate restarts the clock for the next leg.
export class Trial {
  readonly race: Race
  phase: 'ready' | 'running' | 'done' | 'failed' | 'over' = 'ready'
  time = 0
  next = 0
  left: number
  total = 0
  points = 0
  best: number | null
  newBest = false
  private clock = 0
  private from = 0
  constructor(race: Race, best: number | null) {
    this.race = race
    this.best = best
    this.left = race.kind === 'gates' ? race.gates[0].time : race.seconds
  }
  // 3, 2, 1, then nothing once the run is on.
  get count() {
    return this.phase !== 'ready' || this.clock < lead
      ? 0
      : Math.max(1, 3 - Math.floor(this.clock - lead))
  }
  get held() {
    return this.phase === 'ready'
  }
  get over() {
    return this.phase === 'done' || this.phase === 'failed'
  }
  // Beat the target once, and after that beat yourself.
  get goal() {
    return this.best !== null && this.best >= this.race.target ? this.best : this.race.target
  }
  private get passed() {
    const { best, race, points } = this
    return best !== null && best >= race.target ? points > best : points >= race.target
  }
  tick(dt: number, p: Vec, earned: number) {
    this.clock += dt
    if (this.phase === 'ready') {
      if (this.clock < ready) return
      this.phase = 'running'
      this.clock = 0
      this.from = earned
      return
    }
    if (this.over) {
      if (this.clock >= linger) this.phase = 'over'
      return
    }
    if (this.phase !== 'running') return
    this.total += dt
    this.left = Math.max(0, this.left - dt)
    if (this.race.kind === 'points') {
      this.points = Math.round(earned - this.from)
      if (this.left > 1e-9) return
      const won = this.passed
      this.newBest = this.best === null || this.points > this.best
      if (this.newBest) this.best = this.points
      this.end(won ? 'done' : 'failed')
      return
    }
    const g = this.race.gates[this.next]
    // Measured from the rider's middle.
    if (Math.hypot(p.x - g.x, p.y + 0.9 - g.y, p.z - g.z) < gateRadius) {
      this.next++
      if (this.next < this.race.gates.length) {
        this.left = this.race.gates[this.next].time
        return g.boost ? 5 : 0
      }
      this.newBest = this.best === null || this.total < this.best
      if (this.newBest) this.best = this.total
      this.end('done')
    } else if (this.left <= 1e-9) this.end('failed')
  }
  private end(phase: 'done' | 'failed') {
    this.phase = phase
    this.clock = 0
  }
}

// A light ball. Riders knock it ahead of them, and it rolls to a stop.
export class Ball {
  readonly radius = 0.34
  x: number
  y: number
  z: number
  vx = 0
  vy = 0
  vz = 0
  // Rolled distance, for drawing.
  roll = { x: 0, z: 0 }
  goals = 0
  private rest = 0
  readonly home: { x: number; z: number }
  readonly mouth: { x: number; z: number; width: number; height: number }
  constructor(home: Ball['home'], mouth: Ball['mouth']) {
    this.home = home
    this.mouth = mouth
    this.x = home.x
    this.z = home.z
    this.y = this.radius
  }
  reset() {
    Object.assign(this, { x: this.home.x, y: this.radius, z: this.home.z, vx: 0, vy: 0, vz: 0 })
    this.rest = 0
  }
  tick(dt: number, r: Rider, width: number, length: number) {
    if (this.rest > 0) {
      this.rest -= dt
      if (this.rest <= 0) this.reset()
    }
    const before = this.z
    this.vy -= 9.81 * dt
    this.x += this.vx * dt
    this.y += this.vy * dt
    this.z += this.vz * dt
    if (this.y < this.radius) {
      this.y = this.radius
      this.vy = this.vy < -0.8 ? -0.55 * this.vy : 0
      const drag = Math.exp(-0.35 * dt)
      this.vx *= drag
      this.vz *= drag
      if (Math.hypot(this.vx, this.vz) < 0.15) this.vx = this.vz = 0
    }
    if (Math.abs(this.x) > width - this.radius) {
      this.x = Math.sign(this.x) * (width - this.radius)
      this.vx *= -0.6
    }
    if (Math.abs(this.z) > length - this.radius) {
      this.z = Math.sign(this.z) * (length - this.radius)
      this.vz *= -0.6
    }
    this.roll.x += this.vz * dt
    this.roll.z -= this.vx * dt
    // The rider is an upright capsule.
    const dx = this.x - r.x,
      dz = this.z - r.z
    const away = Math.hypot(dx, dz) || 1
    const touch = this.radius + 0.3
    if (away < touch && this.y > r.y - this.radius && this.y < r.y + 1.8) {
      const nx = dx / away,
        nz = dz / away
      const vx = r.speed * Math.sin(r.yaw),
        vz = -r.speed * Math.cos(r.yaw)
      const closing = (vx - this.vx) * nx + (vz - this.vz) * nz
      this.x = r.x + nx * touch
      this.z = r.z + nz * touch
      if (closing > 0) {
        this.vx += 1.5 * closing * nx
        this.vz += 1.5 * closing * nz
        this.vy = Math.max(this.vy, 0.22 * closing)
      }
    }
    const { mouth } = this
    if (
      !this.rest &&
      before < mouth.z &&
      this.z >= mouth.z &&
      Math.abs(this.x - mouth.x) < mouth.width / 2 &&
      this.y < mouth.height
    ) {
      this.goals++
      this.rest = 3
      this.vx *= 0.2
      this.vz *= 0.2
    }
  }
}
