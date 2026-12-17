import { TrickSession, type Session } from './tricks.ts'
import { OriginalSession } from './original.ts'
import { pier, spawn, tokens } from './course.ts'
import { ballSpot, dockyard, goalMouth } from './dockyard.ts'
import { Ball, Challenges, Trial, type Progress } from './goals.ts'
import { floorAt } from './terrain.ts'
import { Cable, type Rail } from './rails.ts'
import { Rider, step, type Controls, type Course } from './skate.ts'
import { Cues, flowAssist } from './cues.ts'

export type Start = { x: number; z: number; yaw: number; y?: number }
export type Park = 'pier' | 'dockyard'

export class Run {
  rider: Rider
  readonly course: Course
  private readonly track: Course
  readonly cables: Cable[]
  readonly start: Start
  // The Dockyard's goals. The host saves progress and best results.
  readonly goals?: Challenges
  readonly ball?: Ball
  trial?: Trial

  private safe: Start & { y: number }
  private stalled = 0
  private anchor = { x: 0, z: 0 }

  tricks?: Session
  // 3A.18: the playground's Flow rider, opt-in on the pier.
  readonly flow: boolean
  readonly cues = new Cues()
  // The reference game's controls and scoring. Takes priority over the others.
  readonly original?: OriginalSession
  constructor(
    start: Start = spawn,
    tricks = false,
    flow = false,
    original = false,
    seed?: number,
    park: Park = 'pier',
    progress?: Progress,
  ) {
    this.course = park === 'dockyard' ? dockyard : pier
    if (park === 'dockyard') {
      // Curved walls only exist under Original rules.
      original = true
      this.goals = new Challenges(progress)
      this.ball = new Ball(ballSpot, goalMouth)
    }
    this.track = { ...this.course }
    if (original) this.tricks = this.original = new OriginalSession(seed)
    else if (tricks) this.tricks = new TrickSession()
    this.start = start
    this.flow = flow && !original
    this.track.rails = this.course.rails.map((r) =>
      r instanceof Cable ? new Cable(r.a, r.b, r.sag, original ? 9 : r.pace) : r,
    )
    this.cables = this.track.rails.filter((r): r is Cable => r instanceof Cable)
    this.rider = this.spawnRider(start.x, start.z, start.y)
    this.rider.yaw = start.yaw
    this.safe = { ...start, y: this.rider.y }
  }

  private spawnRider(x: number, z: number, y?: number) {
    const rider = new Rider(this.course, x, z, y)
    if (this.flow) rider.assist = { ...flowAssist }
    if (this.original) rider.original = rider.standing = true
    return rider
  }

  railIndex(rail: Rail | null | undefined) {
    return rail ? this.track.rails.indexOf(rail) : -1
  }

  collected = new Set<number>()
  private firstCable?: Cable
  linkedCables = false
  score = 0
  combo = 0
  chain = 0
  last = ''
  flash = 0
  remaining = 90
  started = false
  finished = false
  laps = 0
  timed = false
  sound: (hz: number) => void = () => {}
  award = (name: string, points: number) => {
    if (!this.tricks) {
      this.combo = Math.min(8, this.combo + 1)
      this.chain = 2.6
    }
    const earned = points * (this.tricks ? 1 : this.combo)
    this.score += earned
    this.last = name + '  +' + earned
    this.flash = 1.1
    this.sound(380 + this.combo * 65)
  }
  recover(blocked = false) {
    if (this.finished) return
    const { course } = this
    if (this.original) this.original.reset()
    else if (this.tricks) this.tricks = new TrickSession()
    this.goals?.reset()
    this.firstCable = undefined
    this.linkedCables = false
    const { x, y, z, yaw } = this.safe
    this.rider = this.spawnRider(x, z, y)
    this.rider.yaw = yaw
    // A held push should carry us past the obstruction on the next attempt.
    if (blocked) {
      for (let i = 0; i < 12; i++) {
        const angle = yaw + (Math.ceil(i / 2) * (i % 2 ? 1 : -1) * Math.PI) / 6
        const dx = 5 * Math.sin(angle),
          dz = -5 * Math.cos(angle)
        if (
          Math.abs(x + dx) > course.halfWidth ||
          z + dz < (course.minZ ?? -course.halfLength) ||
          z + dz > course.halfLength
        )
          continue
        if (
          !course.surfaces?.sweep(x, y, z, dx, 0, dz) &&
          Math.abs(floorAt(course, x + dx, z + dz, y + 0.15) - y) < 0.2
        ) {
          this.rider.yaw = angle
          break
        }
      }
    }
    this.stalled = 0
    this.last = 'Back on deck'
    this.flash = 1
  }

  private checkProgress(input: Controls) {
    const { course } = this
    const { x, y, z, yaw, speed, air, rail, pitch, roll } = this.rider
    const moving = Math.hypot(x - this.anchor.x, z - this.anchor.z) > 0.15
    if (moving || air || rail || input.push <= 0 || input.crouch) {
      this.stalled = 0
      this.anchor.x = x
      this.anchor.z = z
    } else if ((this.stalled += step) >= 0.75) {
      this.recover(true)
      return
    }
    if (
      air ||
      rail ||
      speed < 1 ||
      Math.abs(pitch) + Math.abs(roll) > 0.15 ||
      Math.abs(x) > course.halfWidth - 2 ||
      z < (course.minZ ?? -course.halfLength) + 2 ||
      z > course.halfLength - 2 ||
      Math.hypot(x - this.safe.x, z - this.safe.z) < 2
    )
      return
    const dx = 2 * Math.sin(yaw),
      dz = -2 * Math.cos(yaw)
    if (
      Math.abs(floorAt(course, x + dx, z + dz, y + 0.15) - y) < 0.15 &&
      !course.walls?.some((w) => w.covers(w.local({ x, y, z }).t) && w.local({ x, y, z }).d > -2) &&
      !course.surfaces?.sweep(x, y, z, dx, 0, dz)
    )
      this.safe = { x, y, z, yaw }
  }

  // Score so far, counting the line still open.
  get earned() {
    return this.score + (this.tricks?.combo.pending ?? 0)
  }

  // Runs the clock. Returns false while the countdown holds the rider.
  private runTrial(trial: Trial) {
    const kick = trial.tick(step, this.rider, this.earned)
    if (kick) this.rider.speed += kick
    if (trial.over && trial.race.kind === 'points' && this.original?.combo.pending)
      this.award('Banked', this.original.combo.bank())
    if (trial.phase === 'over') this.trial = undefined
    return !trial.held
  }

  tick(input: Controls) {
    if (this.finished) return
    if (this.trial && !this.runTrial(this.trial)) return
    if (input.push > 0 || input.jump || input.crouch) this.started = true
    if (this.timed && this.started && (this.remaining -= step) <= 1e-8) {
      this.finished = true
      this.remaining = 0
      return
    }
    if ((this.chain -= step) <= 0) this.combo = 0
    this.flash -= step
    const r = this.rider
    if (
      !Number.isFinite(r.x + r.y + r.z + r.yaw + r.vy + r.speed) ||
      r.y < -1 ||
      Math.abs(r.x) > this.course.halfWidth ||
      r.z < (this.course.minZ ?? -this.course.halfLength) ||
      r.z > this.course.halfLength
    ) {
      this.recover()
      return
    }
    if (input.jump && !r.air) this.sound(185)
    for (const cable of this.cables) cable.advance(step)
    const prior = r.rail
    if (this.tricks?.filter) input = this.tricks.filter(r, input)
    this.cues.before(r)
    r.tick(this.track, input, this.tricks?.landed ?? this.award)
    this.cues.after(r)
    // Trick sessions choose grind or slide drag themselves.
    if (this.flow && !this.tricks) r.grinding = r.railStance === '50-50'
    if (r.rail instanceof Cable) {
      if (r.rail !== prior) {
        this.linkedCables = !!this.firstCable && this.firstCable !== r.rail
        this.firstCable = r.rail
        this.sound(this.linkedCables ? 880 : 660)
      }
    } else if (!r.air) {
      this.firstCable = undefined
      this.linkedCables = false
    }
    if (this.tricks) {
      const bank = this.tricks.tick(r, input)
      if (bank) this.award('Banked', bank)
    }
    if (this.ball) this.ball.tick(step, r, this.course.halfWidth, this.course.halfLength)
    if (this.goals && this.original)
      this.goals.tick({
        rider: r,
        session: this.original,
        goals: this.ball?.goals ?? 0,
        onDrop: !!this.course.drops?.(r.x, r.z) && r.y > 1,
      })
    this.checkProgress(input)
    // Sun chips belong to the arcade modes.
    if (r !== this.rider || this.original) return
    tokens.forEach(([x, z], i) => {
      if (
        !this.collected.has(i) &&
        Math.hypot(x - r.x, z - r.z) < 1.35 &&
        Math.abs(r.y - pier.height(x, z)) < 4.5 &&
        // A chip in the underpass belongs to the lower route.
        floorAt(pier, x, z, r.y) <= pier.height(x, z) + 0.15
      ) {
        this.collected.add(i)
        this.award('Sun chip', 100)
        if (this.collected.size === tokens.length) {
          this.laps++
          this.award('Full set', 1000)
          this.collected.clear()
        }
      }
    })
  }
}
