import { Cable } from './rails.ts'
import { clamp } from './motion.ts'
import { step, type Controls, type Rider } from './skate.ts'

export const bankDelay = 3.36
const holds = {
  Casper: [150, 125],
  'Nose Casper': [150, 125],
  Primo: [150, 125],
  '50-50': [100, 104],
  Boardslide: [150, 125],
  Darkslide: [300, 187.5],
  Manual: [50, 62.5],
  'Nose manual': [50, 62.5],
  '5-0': [100, 104],
  Nosegrind: [100, 104],
  Noseslide: [150, 125],
  Tailslide: [150, 125],
  Bluntslide: [150, 125],
} as const
export type Hold = keyof typeof holds
type RailMove = Exclude<Hold, 'Manual' | 'Nose manual' | 'Casper' | 'Nose Casper' | 'Primo'>
export const flips = {
  Kickflip: 200,
  Hardflip: 300,
  '360 Flip': 400,
  '360 Shuv-it': 250,
  'Varial Kickflip': 300,
  Impossible: 350,
}
export const grabs = {
  Indy: 200,
  Method: 250,
  'Nose Grab': 250,
  'Tail Grab': 200,
  Judo: 300,
  Mute: 200,
  Stalefish: 300,
  Melon: 250,
  Crossbone: 300,
  'Tuck Knee': 300,
}
export type Flip = keyof typeof flips
export type Grab = keyof typeof grabs

// Keep fractions until the bank. An entry takes its repeat factor once,
// even when the player continues to earn points over many physics ticks.
export class Combo {
  pending = 0
  idle = 0
  count = 0
  last = ''
  factor = 1
  private repeats = new Map<string, number>()
  private rate = 0
  held: Hold | null = null

  private credit(name: string, value: number, key: string) {
    const seen = this.repeats.get(key) ?? 0
    this.repeats.set(key, seen + 1)
    this.factor = Math.max(0.25, 1 - 0.25 * seen)
    this.pending += value * this.factor
    this.last = name
    this.idle = 0
  }

  add(name: string, value: number, key = name) {
    this.count++
    this.credit(name, value, key)
  }

  // Another trick in the same flight. It repeats on its own but is not a
  // separate move in the line.
  part(name: string, value: number, key: string) {
    this.credit(name, value, key)
  }

  slideTurn(halfTurn: number) {
    if (!this.held) return
    const label = this.held + ' + ' + halfTurn * 180 + '°'
    this.credit(label, 100, label)
  }

  // The label can say more than the trick that repeats, such as its direction.
  hold(name: Hold | null, multiplier = 1, label: string = name ?? '') {
    if (name === this.held) return
    this.held = name
    this.rate = 0
    if (!name) return
    const [start, rate] = holds[name]
    this.add(label, start * multiplier, name)
    this.rate = rate * this.factor * multiplier
  }

  tick(busy: boolean) {
    this.pending += this.rate * step
    this.idle = busy || this.held || !this.count ? 0 : this.idle + step
    if (this.idle + 1e-9 < bankDelay) return 0
    return this.bank()
  }

  // Cash in the open line early.
  bank() {
    const value = Math.round(this.pending)
    this.clear()
    return value
  }

  clear() {
    this.held = null
    this.rate = this.pending = this.idle = this.count = 0
    this.factor = 1
    this.repeats.clear()
    this.last = ''
  }
}

export function spinPoints(degrees: number) {
  const turns = Math.floor((Math.abs(degrees) + 35) / 180)
  return { degrees: turns * 180, points: [0, 150, 400, 750, 1200][turns] ?? 400 * turns }
}

function selectGrab({ turn, push, manual }: Controls): Grab {
  if (push < 0) {
    if (manual) return 'Tuck Knee'
    return turn < -0.4 ? 'Crossbone' : turn > 0.4 ? 'Judo' : 'Tail Grab'
  }
  if (manual) return turn < -0.4 ? 'Melon' : turn > 0.4 ? 'Stalefish' : 'Mute'
  return turn < -0.4 ? 'Method' : turn > 0.4 ? 'Nose Grab' : 'Indy'
}

export type TrickPose = {
  name: string
  phase: number
  degrees: number
  // Deck rotations so far, when a flip turns more than once.
  turns?: number
  // Sideways grinds. Which way the nose turns, positive to the left, and which
  // side of the rail the middle of the board sits on, positive to the right.
  side?: number
  shift?: number
  // Body rotation in radians, positive for a backflip.
  somersault?: number
}
export interface Session {
  combo: Combo
  pose: TrickPose
  label?: string
  landed: (move: string, value: number) => void
  filter?(r: Rider, input: Controls): Controls
  // Returns a newly banked score.
  tick(r: Rider, input: Controls): number
}

// One air sequence can include a flip, a grab and a spin. Only completed
// actions are credited, once, at the actual surface or rail contact.
class Flight {
  flip?: Flip
  flipTime = 0
  flipLength = 0
  late = false
  grab?: Grab
  grip = 0
  grabbed = false
  degrees = 0
  age = 0
  popped = false

  advance(r: Rider, input: Controls) {
    this.age = r.air
    this.popped = r.didPop
    const left = r.trickWindow
    if (r.wallTime || left === null) return
    const late = this.age >= 0.18
    if (input.flip && !this.flip && !this.grab && left >= (late ? 0.3 : 0.45)) {
      this.flip = input.manual
        ? input.turn < -0.4
          ? 'Varial Kickflip'
          : input.turn > 0.4
            ? 'Impossible'
            : '360 Shuv-it'
        : input.turn < -0.4
          ? 'Hardflip'
          : input.turn > 0.4
            ? '360 Flip'
            : 'Kickflip'
      this.late = late
      this.flipLength = Math.min(left, late ? 0.34 : 0.44)
    }
    if (this.flip && this.flipTime < this.flipLength) {
      // Tighten playback as a rail locks. An unexpected impact can still
      // interrupt the animation before the minimum completion time.
      this.flipLength = Math.min(this.flipLength, Math.max(0.29, this.flipTime + left))
      this.flipTime += step
    } else if (input.grab && !this.grabbed && (this.grab || left >= 0.12)) {
      this.grab ??= selectGrab(input)
      this.grip += step
      this.grabbed = this.grip >= 0.12
    } else if (!input.grab && !this.grabbed) {
      this.grip = 0
      this.grab = undefined
    }
    this.degrees = (r.boardSpin * 180) / Math.PI
  }

  pose(input: Controls): TrickPose {
    const degrees = this.degrees
    if (this.flip && !this.grab)
      return {
        name: (this.late ? 'Late ' : '') + this.flip,
        phase: clamp(this.flipTime / this.flipLength),
        degrees,
      }
    if (this.grab)
      return { name: this.grab, phase: input.grab ? clamp(this.grip / 0.12) : 0, degrees }
    return { name: degrees ? 'Spin' : this.popped ? 'Ollie' : '', phase: 0, degrees }
  }

  land(combo: Combo, rail: boolean) {
    const before = combo.count
    if (this.flip && this.flipTime + 1e-9 >= this.flipLength)
      combo.add(
        (this.late ? 'Late ' : '') + this.flip,
        flips[this.flip] * (this.late ? 1.5 : 1),
        this.flip,
      )
    if (this.grab && this.grabbed) combo.add(this.grab, grabs[this.grab])
    const spin = spinPoints(this.degrees)
    if (!rail && spin.points) combo.add(spin.degrees + '° spin', spin.points)
    if (this.popped && this.age > 0.1 && combo.count === before) combo.add('Ollie', 50)
  }
}

export class TrickSession implements Session {
  combo = new Combo()
  pose: TrickPose = { name: '', phase: 0, degrees: 0 }
  private flight?: Flight
  private tilt = 0
  private rail: RailMove | null = null
  private requested: RailMove | null = null
  private nose = false
  private special = ''
  private slideDegrees = 0
  private uninterrupted = 0
  private credited = 0

  private scoreSlide(angle: number) {
    const delta = angle - this.slideDegrees
    this.slideDegrees = angle
    if (this.uninterrupted * delta < 0) this.uninterrupted = 0
    const before = spinPoints(this.uninterrupted).degrees
    this.uninterrupted += delta
    if (spinPoints(this.uninterrupted).degrees > before) this.combo.slideTurn(++this.credited)
  }

  // Only use confirmed movement events. The classic automatic flip and
  // quarter-second rail awards belong exclusively to the arcade rules.
  landed = (move: string) => {
    if (move === 'Wallplant' || move === 'Spine transfer') this.special = move
  }

  tick(r: Rider, input: Controls) {
    const c = this.combo
    if (r.box) {
      this.flight = undefined
      this.requested = this.rail = null
      this.tilt = 0
      this.special = ''
      this.pose = r.box.pose(r.air, r.duration)
      c.hold(r.box.state === 'slide' ? r.box.name : null)
      if (r.box.state === 'slide') this.scoreSlide(this.pose.degrees)
      else this.slideDegrees = this.uninterrupted = this.credited = 0
      return c.tick(true)
    }
    this.pose = { name: '', phase: 0, degrees: 0 }
    if (r.air) {
      this.flight ??= new Flight()
      this.flight.advance(r, input)
      this.pose = this.flight.pose(input)
    } else if (this.flight) {
      if (this.special === 'Wallplant') c.add('Wallplant', 300)
      else if (r.speed > 1) {
        if (this.special === 'Spine transfer') c.add('Spine transfer', 150)
        this.flight.land(c, !!r.rail)
      }
      this.flight = undefined
    }
    this.special = ''
    const eligible = !r.air && !r.rail && r.speed > 1 && input.push >= 0 && !input.crouch
    if (this.nose !== !!input.noseManual) this.tilt = 0
    this.nose = !!input.noseManual
    this.tilt = eligible && (input.manual || this.nose) ? this.tilt + step : 0
    const balance = this.nose ? 'Nose manual' : 'Manual'
    const manual = this.tilt + 1e-9 >= 0.2
    // A short tap during final guidance can pick the stance. Never award
    // a trick on prediction alone or carry a cancelled request onto the ground.
    if (r.rail || (r.railTarget && r.railTarget.time <= 0.25)) {
      if (input.flip) this.requested = 'Darkslide'
      else if (input.grab) this.requested = 'Boardslide'
      else if (this.nose) this.requested = 'Nosegrind'
      else if (input.manual) this.requested = '5-0'
    } else this.requested = null
    if (r.rail) {
      this.rail ??= this.requested ?? r.railStance
      this.requested = null
      this.pose.name = this.rail
    } else this.rail = null
    r.grinding = this.rail === '50-50' || this.rail === '5-0' || this.rail === 'Nosegrind'
    if (manual) this.pose.name = balance
    c.hold(
      r.hanging || (r.tipping && !r.speed)
        ? null
        : (this.rail ?? (this.tilt + 1e-9 >= 0.92 ? balance : null)),
      r.rail instanceof Cable ? 1.5 : 1,
    )
    return c.tick(!!r.air || !!r.rail || manual)
  }
}
