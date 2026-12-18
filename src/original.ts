// Original mode: one jump button, automatic tricks and a single combo.
// Rules and numbers were measured from the reference capture. The code is
// independent. See docs/original-mode.md for what is and is not matched.
import { Cable } from './rails.ts'
import { clamp } from './motion.ts'
import { step, type Controls, type DeckContact, type Rider } from './skate.ts'
import type { BoxMove } from './box-slide.ts'
import {
  Combo,
  flips,
  grabs,
  spinPoints,
  type Flip,
  type Grab,
  type Hold,
  type Session,
  type TrickPose,
} from './tricks.ts'

// Seconds each flip takes at normal speed, and the spin rate in degrees per
// second of those that can hold their rotation through a long flight.
const lengths: Record<Flip, number> = {
  Kickflip: 0.6,
  '360 Flip': 0.72,
  Impossible: 0.6,
  Hardflip: 0.55,
  '360 Shuv-it': 0.62,
  'Varial Kickflip': 0.6,
}
const repeats: Partial<Record<Flip, { from: number; rate: number }>> = {
  Kickflip: { from: 0.37, rate: 990 },
  '360 Flip': { from: 0.4, rate: 1140 },
  Impossible: { from: 0.4, rate: 1230 },
  '360 Shuv-it': { from: 0.4, rate: 1050 },
}
const flipNames = Object.keys(flips) as Flip[]
const holdable = flipNames.filter((f) => repeats[f])
const grabNames = Object.keys(grabs) as Grab[]
const rush = 1.75
const bigAir = 0.85
const darkRoll = 0.37
const copingStances = ['Boardslide', 'Bluntslide', 'Noseslide'] as const

const counts = ['', '', 'Double', 'Triple', 'Quadruple', 'Quintuple', 'Sextuple']
export function multiple(name: string, turns: number) {
  if (turns <= 1) return name
  if (name === '360 Shuv-it') return 360 * turns + ' Shuv-it'
  return (counts[turns] ?? turns + 'x') + ' ' + name
}

// Playback rate that finishes a flip before a rail or the ground. A rail
// needs more margin, and a flip that cannot make it is dropped.
export function flipRate(name: Flip, left: number, rail: boolean) {
  const room = left - (rail ? 0.15 : 0.05)
  const rate = room > 0 ? Math.max(1, lengths[name] / room) : Infinity
  if (rail) return rate > rush ? null : rate
  return left < 0.45 ? null : Math.min(rush, rate)
}

// Extra rotations that fit between the start of the hold and the catch.
export function extraTurns(name: Flip, left: number) {
  const hold = repeats[name]
  if (!hold) return { turns: 0, seconds: 0 }
  const room = left - lengths[name] - 0.15
  const turns = room > 0 ? Math.round((room * hold.rate) / 360) : 0
  if (turns < 1) return { turns: 0, seconds: 0 }
  const rate = Math.min(hold.rate * 1.4, Math.max(hold.rate * 0.6, (turns * 360) / room))
  return { turns, seconds: (turns * 360) / rate }
}

export function somersaultTurns(left: number) {
  const turns = Math.round((left * 350) / 360)
  if (turns > 3) return 3
  if (turns < 1) return 0
  return (turns * 360) / left > 350 * 1.4 ? turns - 1 : turns
}

// Trucks 0.243 m from the middle, wheels 0.1 m to each side. If neither
// truck reaches the rail the deck or a tip takes it.
export function deckStance({
  angle,
  offset,
  assisted,
  hop,
  stance,
}: DeckContact): Hold | 'straight' {
  if (stance) return stance as Hold | 'straight'
  const across = Math.sin(angle),
    along = Math.abs(Math.cos(angle))
  if (hop && along >= Math.SQRT1_2) return 'straight'
  const centre = assisted ? 0 : offset
  const reach = 0.1 * along
  if (
    Math.abs(across) < 0.2 ||
    [-0.243, 0.243].some((k) => Math.abs(centre + k * across) <= reach + 1e-9)
  )
    return 'straight'
  // Assistance centres the board. Keep the tip it would have landed on.
  const at = assisted ? -offset / Math.sign(across) : -offset / across
  if (Math.abs(at) > (assisted ? 0.3 : 0.243)) return at > 0 ? 'Noseslide' : 'Bluntslide'
  return 'Boardslide'
}

// Sideways grinds are named by where the chest faces. Looking down the rail is
// backside, except on a bluntslide, where it is frontside.
export function slideName(stance: Hold, side: number, fakie: boolean) {
  if (!['Boardslide', 'Noseslide', 'Bluntslide', 'Darkslide'].includes(stance)) return stance
  const forward = side > 0 !== fakie
  return (forward === (stance === 'Bluntslide') ? 'Frontside ' : 'Backside ') + stance
}

// Keys build up to full steering in 0.1 s and let go slightly faster, so a tap
// leans less than a hold.
export function easeSteer(from: number, to: number, seconds: number) {
  const rate = to && Math.sign(from) !== -Math.sign(to) ? 10 : 12
  const most = rate * Math.min(0.1, Math.max(0, seconds))
  return from + clamp(to - from, -most, most)
}

function random(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// Everything that happens between leaving and touching something.
class Air {
  age = 0
  flip?: Flip
  late = false
  since = 0
  rate = 1
  extra = 0
  extraFrom = 0
  extraSeconds = 0
  // Whole rotations already credited, counting the first.
  turns = 0
  long = false
  grab?: Grab
  grabbed = 0
  judged = false
  tumble = 0
  flipped = 0
  tumbling = 0
  angle = 0
  credited = 0
  darkWait = false
  dark = false
  ollie = false
  entry = false
  spin = 0
  vert = false
  wall = false
  parts: { name: string; turns: number; late?: boolean }[] = []
}

export class OriginalSession implements Session {
  combo = new Combo()
  pose: TrickPose = { name: '', phase: 0, degrees: 0 }
  label = ''
  readonly seed: number
  private next: () => number
  private air?: Air
  private pops = 0
  private planted = false
  private rail: Hold | null = null
  private dark = false
  private railName = ''
  private railFakie = false
  private bumps = 0
  private plantedAt = 0
  private facing = { side: 1, shift: 0 }
  private straight: Hold | null = null
  private balance = 0
  private balanceNose = false
  private offGround = 0
  private spent = false
  private boxRun = 0
  private boxKept = 0
  private boxCredited = 0
  private boxDegrees = 0
  private lateHeld = false
  private wasHeld = false
  private lateAsked = false

  constructor(seed = Math.floor(Math.random() * 2 ** 32)) {
    this.seed = seed
    this.next = random(seed)
  }

  // Recovery drops the open line but keeps the same run of random tricks.
  reset() {
    this.combo.clear()
    this.air = undefined
    this.rail = this.straight = null
    this.dark = this.lateHeld = this.lateAsked = this.wasHeld = this.spent = false
    this.pops = this.balance = this.offGround = 0
    this.pose = { name: '', phase: 0, degrees: 0 }
    this.label = ''
  }

  // Rotations of a somersault so far in this flight.
  somersault(name: 'Backflip' | 'Frontflip') {
    return this.air?.parts.find((p) => p.name === name)?.turns ?? 0
  }
  // The manual being held, once it counts as one.
  balancing: '' | 'Manual' | 'Nose manual' = ''

  // Classic awards do not apply here.
  landed = () => {}

  // A press after 0.25 s of flight asks for a late flip and never charges a
  // jump. Standing riders jump on release without charging.
  filter(r: Rider, input: Controls): Controls {
    const held = !!input.crouch
    const pressed = (held && !this.wasHeld) || (input.jump && !this.wasHeld && !held)
    this.wasHeld = held
    if (pressed && r.air > 0.25) this.lateAsked = this.lateHeld = true
    const late = this.lateHeld
    if (!held || (!r.air && !r.rail)) this.lateHeld = false
    r.boxMove ??= this.rollBox()
    return {
      turn: input.turn,
      push: input.push,
      cruise: input.cruise,
      manual: input.manual,
      noseManual: input.noseManual,
      exitSlide: input.exitSlide,
      jump: input.jump && !late,
      crouch: held && !this.lateHeld && !r.standing,
    }
  }

  private rollBox(): BoxMove {
    if (this.next() < 0.5) return 'Primo'
    return this.next() < 0.5 ? 'Nose Casper' : 'Casper'
  }
  private pick<T>(list: readonly T[]) {
    return list[Math.min(list.length - 1, Math.floor(this.next() * list.length))]
  }
  private chance(p: number) {
    return this.next() < p
  }

  tick(r: Rider, input: Controls) {
    const c = this.combo
    const popped = r.pops !== this.pops
    this.pops = r.pops
    if (r.air) {
      if (!this.air || popped) {
        // A grace jump keeps the same flight. Leaving a rail starts another.
        if (!this.air || this.rail) this.air = this.begin(r)
        if (popped) this.pop(r, this.air)
      }
      if (r.box) this.pose = r.box.pose(r.air, r.duration)
      else this.fly(r, this.air, input)
    } else if (this.air) {
      this.land(r, this.air)
      this.air = undefined
      r.spinLocked = false
    }
    this.lateAsked = false
    this.onBox(r)
    if (r.rail) this.grind(r)
    else this.rail = this.straight = null
    if (!r.rail && !r.air) r.dark = this.dark = false
    const manual = this.manual(r, input)
    r.balancing = manual ? r.balancing + step : 0
    this.balancing = manual ? this.manualName : ''
    if (!r.air && !r.box) {
      this.pose = {
        name: this.rail ?? (manual ? this.manualName : ''),
        // The deck is already rolled over when a darkslide lands.
        phase: this.dark ? 1 : 0,
        degrees: 0,
        ...(this.rail ? this.facing : undefined),
      }
      this.label = this.rail ? this.railName : this.pose.name
    }
    if (r.box?.state === 'slide') c.hold(r.box.name)
    else if (this.rail && !r.hanging)
      c.hold(this.rail, r.rail instanceof Cable ? 1.5 : 1, this.railName)
    else c.hold(this.balance + 1e-9 >= 0.92 && manual ? this.manualName : null)
    if (r.box?.state === 'slide') this.spinBox(r)
    return c.tick(!!r.air || !!r.rail || !!r.box || manual)
  }

  private begin(r: Rider) {
    const air = new Air()
    air.vert = r.takeoff === 'vert' || r.takeoff === 'spine'
    this.planted = false
    this.plantedAt = 0
    return air
  }

  // Each flight is one entry in the line. Its parts repeat separately.
  private credit(air: Air, key: string, value: number) {
    const label = this.nameOf(air)
    if (air.entry) this.combo.part(label, value, key)
    else this.combo.add(label, value, key)
    air.entry = true
  }
  private nameOf(air: Air) {
    const parts = air.parts.map((p) => (p.late ? 'Late ' : '') + multiple(p.name, p.turns))
    if (!parts.length && air.ollie) parts.push('Ollie')
    if (air.spin) parts.push(String(air.spin * 180))
    this.label = parts.join(' + ')
    return this.label
  }

  private left(r: Rider) {
    return r.trickWindow ?? (r.blocked ? -1 : Math.max(0, r.duration - r.air))
  }

  // The jump rolls one of six flips, then checks what the flight allows.
  private pop(r: Rider, air: Air) {
    r.boxMove = undefined
    // An aimed launch plays its own tricks.
    if (r.box || r.launched?.tricks) return
    const rail = r.railTarget
    const left = this.left(r)
    const fromDark = this.dark
    this.dark = r.dark = false
    air.rate = 1
    if (fromDark) return
    const flip = this.pick(flipNames)
    const total = r.air + left
    const vert = air.vert || r.takeoff === 'drive'
    if (rail && this.rollsDark(r, rail.time)) {
      if (r.takeoff !== 'rail') {
        air.dark = this.dark = r.dark = true
        return
      }
      // Off a rail the choice waits, so a tap of steering can still refuse it.
      if (Math.abs(r.steering) <= 0.3) {
        air.darkWait = true
        return
      }
    }
    if (!rail && !r.blocked) {
      const fits = holdable.filter((f) => total >= bigAir + lengths[f])
      if (vert && total >= bigAir) {
        if (r.takeoff === 'drive' ? !fits.length : this.chance(1 / 3)) air.tumble = -1
      } else if (r.takeoff === 'ollie' && r.drop >= 8.5 && total >= bigAir) air.tumble = -1
      if (!air.tumble && vert && total >= bigAir + lengths[flip] && fits.length)
        air.long = r.takeoff === 'drive' || this.chance(0.5)
      if (air.long) return this.startFlip(r, air, fits.includes(flip) ? flip : this.pick(fits))
    }
    const rate = r.blocked || air.tumble ? null : flipRate(flip, left, !!rail)
    if (rate) this.startFlip(r, air, flip, rate)
    else {
      air.ollie = true
      this.credit(air, 'Ollie', 50)
    }
  }

  private startFlip(r: Rider, air: Air, flip: Flip, rate = 1, late = false) {
    air.flip = flip
    air.rate = rate
    air.late = late
    air.since = 0
    air.turns = 1
    if (air.long) {
      const extra = extraTurns(flip, this.left(r))
      air.extra = extra.turns
      air.extraSeconds = extra.seconds
      air.extraFrom = repeats[flip]!.from
    }
    air.parts.push({ name: flip, turns: 1, late })
    this.credit(air, (late ? 'Late ' : '') + flip, flips[flip] * (late ? 1.5 : 1))
  }

  // A jump whose deck would land broadside becomes a darkslide when there is
  // time to roll the board over. Copings never do.
  private rollsDark(r: Rider, time: number) {
    const plan = r.railTarget
    if (!plan || ('coping' in plan.rail && plan.rail.coping)) return false
    if (time - 0.15 < darkRoll / rush) return false
    return deckStance(r.deckAhead(time)) === 'Boardslide'
  }

  private fly(r: Rider, air: Air, input: Controls) {
    const left = this.left(r)
    const rail = r.railTarget
    air.age = r.air
    if (r.wallTime && !this.planted && (!this.plantedAt || r.air - this.plantedAt >= 1)) {
      this.planted = true
      this.plantedAt = r.air
      air.parts.push({ name: 'Wallplant', turns: 1 })
      this.credit(air, 'Wallplant', 300)
    } else if (!r.wallTime) this.planted = false
    if (air.darkWait) {
      if (Math.abs(input.turn) > 0.3 || air.flip || !rail) air.darkWait = false
      else if (rail.time - step - 0.15 < darkRoll / rush) {
        air.darkWait = false
        if (this.rollsDark(r, rail.time)) air.dark = this.dark = r.dark = true
      }
    } else if (air.dark && !rail) air.dark = this.dark = r.dark = false
    // A quarter second out, settle the grind. Copings pick their own.
    const coping = rail && 'coping' in rail.rail && rail.rail.coping
    if (rail && !coping && rail.time <= 0.25 + 1e-6 && !air.darkWait)
      r.commitTo(deckStance(r.deckAhead(rail.time)))
    if (this.lateAsked && !air.flip && !air.dark && !air.tumble && !r.wallTime && left >= 0.3) {
      const flip = this.pick(flipNames)
      // Late flips may rush further than a fresh jump, but never past 1.75x.
      const rate = rail ? flipRate(flip, left, true) : flipRate(flip, Math.max(0.45, left), false)!
      if (rate) {
        air.grab = undefined
        air.grabbed = 0
        air.judged = true
        this.startFlip(r, air, flip, rate, true)
      }
    }
    this.spinFlip(air)
    if (r.launched?.tricks) this.launchTricks(r, air, left)
    else {
      this.bigAir(r, air, left)
      this.tumble(r, air, left)
    }
    const turns = spinPoints((r.turned * 180) / Math.PI).degrees / 180
    const spin = turns >= (air.vert ? 2 : 1) ? turns : 0
    if (spin !== air.spin) {
      air.spin = spin
      if (air.entry) this.combo.last = this.nameOf(air)
    }
    this.pose = this.airPose(r, air)
    this.label = this.nameOf(air)
  }

  private spinFlip(air: Air) {
    if (!air.flip) return
    air.since += step
    const held = air.since - air.extraFrom
    if (!air.extra || held <= 0) return
    const done = Math.min(air.extra, Math.ceil((held / air.extraSeconds) * air.extra - 1e-6))
    const part = air.parts.find((p) => p.name === air.flip)!
    while (part.turns < 1 + done) {
      part.turns++
      this.credit(air, multiple(air.flip, part.turns), flips[air.flip])
    }
  }

  // Steep lips, spines and powered rails throw a random grab, with the
  // somersault if the jump rolled one.
  private bigAir(r: Rider, air: Air, left: number) {
    const eligible = air.vert || r.takeoff === 'drive' || air.tumble
    if (!air.judged && (r.air > 0.05 || (air.tumble && !air.vert))) {
      if (r.air > 0.3) air.judged = true
      const cut = air.flip ? lengths[air.flip] : 0
      if (eligible && !air.long && !air.dark && left >= 0 && !r.railTarget) {
        if (air.tumble || r.air + left >= bigAir + cut) {
          air.judged = true
          air.grab = this.pick(grabNames)
        }
      }
    }
    if (!air.grab) return
    if (left >= 0 && left < 0.45) {
      if (!air.grabbed) air.grab = undefined
      return
    }
    if (r.air < (air.flip ? lengths[air.flip] : 0)) return
    if (!air.grabbed) {
      air.parts.push({ name: air.grab, turns: 1 })
      this.credit(air, air.grab, grabs[air.grab])
    }
    air.grabbed += step
  }

  // Thrown at a target: somersaults in a Method, then a Judo for the last 1.2 s.
  private launchTricks(r: Rider, air: Air, left: number) {
    r.spinLocked = left > 1.2
    const grab = left <= 0.42 || r.air < 0.15 ? undefined : left > 1.2 ? 'Method' : 'Judo'
    if (grab !== air.grab) {
      air.grab = grab
      air.grabbed = 0
      if (grab) {
        air.parts.push({ name: grab, turns: 1 })
        this.credit(air, grab, grabs[grab])
      }
    }
    if (air.grab) air.grabbed += step
    if (grab === 'Method' && !air.tumble) air.tumble = -1
    if (air.tumble && left - 1.25 > 0) this.tumble(r, air, left - 1.25, left > 1.2)
    else if (air.flipped) air.angle = air.flipped * 360
  }

  private tumble(r: Rider, air: Air, left: number, locked = !!air.tumble) {
    r.spinLocked = locked
    if (!air.tumble) return
    const steady = r.takeoff === 'spine' || !air.vert
    if (!air.flipped) {
      if (air.grabbed < (steady ? step : 0.15) || left <= 0) return
      air.flipped = somersaultTurns(left)
      if (!air.flipped) {
        air.tumble = 0
        return
      }
      air.tumbling = left
      air.angle = 0
    }
    // Follow the live landing forecast without ever turning backward.
    const before = air.angle
    const remaining = air.flipped * 360 - before
    const rate = left > step ? remaining / left : remaining / step
    air.angle = Math.min(air.flipped * 360, before + Math.min(rate, 700) * step)
    const name = this.forward(r) ? 'Frontflip' : 'Backflip'
    while (air.credited < Math.min(air.flipped, Math.ceil(air.angle / 360 - 1e-6))) {
      air.credited++
      let part = air.parts.find((p) => p.name === name)
      if (part) part.turns++
      else air.parts.push((part = { name, turns: 1 }))
      this.credit(air, multiple(name, part.turns), 750)
    }
  }

  // Over a spine the rider tips forward, and so does a switch aimed launch.
  private forward(r: Rider) {
    return r.takeoff === 'spine' || (r.takeoff === 'pad' && r.fakie)
  }

  private airPose(r: Rider, air: Air): TrickPose {
    // Off a curved wall the board's own axes already hold its spin.
    const degrees = r.board ? 0 : (r.boardSpin * 180) / Math.PI
    const tumble = air.flipped ? (air.angle * Math.PI) / 180 : 0
    const somersault = this.forward(r) ? -tumble : tumble
    if (air.dark) {
      const t = r.railTarget ? clamp(1 - (r.railTarget.time - 0.15) / darkRoll) : 1
      return { name: 'Darkslide', phase: t, degrees }
    }
    if (air.flip) {
      const held = clamp((air.since - air.extraFrom) / (air.extraSeconds || 1))
      const pausedFor = air.extra ? held * air.extraSeconds : 0
      const phase = clamp(((air.since - pausedFor) * air.rate) / lengths[air.flip])
      if (phase < 1 || !air.grabbed)
        return {
          name: air.flip,
          phase: phase < 1 ? phase : 0,
          turns: phase < 1 ? phase + (air.extra ? held * air.extra : 0) : 0,
          degrees,
          somersault,
        }
    }
    if (air.grab && air.grabbed) {
      const left = this.left(r)
      const phase = Math.min(clamp(air.grabbed / 0.15), left >= 0 ? clamp(left / 0.3) : 1)
      return { name: air.grab, phase, degrees, somersault }
    }
    const pop = air.ollie ? clamp(r.air / 0.354) : 0
    return { name: air.ollie ? 'Ollie' : '', phase: pop < 1 ? pop : 0, degrees, somersault }
  }

  // Spins pay on a riding landing. Flips, grabs and somersaults already have.
  private land(r: Rider, air: Air) {
    const sliding = r.box?.state === 'slide'
    this.boxRun = sliding ? (r.turned * 180) / Math.PI : 0
    if (r.rail || sliding) air.spin = 0
    const label = this.nameOf(air)
    if (air.spin) this.credit(air, String(air.spin * 180), spinPoints(air.spin * 180).points)
    else if (air.entry) this.combo.last = label
  }

  private grind(r: Rider) {
    if (this.rail && !r.newRail) {
      // Sliding back down a rail turns a frontside slide backside.
      if (r.fakie !== this.railFakie) {
        this.railFakie = r.fakie
        this.facing = { side: this.facing.side, shift: -this.facing.shift }
        this.combo.last = this.railName = slideName(this.rail, this.facing.side, r.fakie)
      }
      return
    }
    r.newRail = false
    this.railFakie = r.fakie
    const coping = !!r.rail && 'coping' in r.rail && !!r.rail.coping
    const stance = this.dark ? 'Darkslide' : deckStance(r.deck)
    // One roll per flight, so a connected run keeps its stance.
    this.straight ??= this.chance(0.5) ? 'Nosegrind' : this.chance(0.5) ? '50-50' : '5-0'
    this.rail = coping ? this.pick(copingStances) : stance === 'straight' ? this.straight : stance
    this.dark = r.dark = this.rail === 'Darkslide'
    // Spinning or approaching from the other side reverses a slide. Past a
    // quarter turn the rider is switch, so the body turns the other way.
    const { angle } = r.deck
    const lead = Math.sin(angle) > 0 ? 1 : -1
    const tip = this.rail === 'Noseslide' ? -1 : this.rail === 'Bluntslide' ? 1 : 0
    this.facing = { side: Math.cos(angle) < 0 ? lead : -lead, shift: lead * tip }
    this.railName = slideName(this.rail, this.facing.side, r.fakie)
    r.grinding = this.rail === this.straight
  }

  private get manualName(): 'Manual' | 'Nose manual' {
    return this.balanceNose ? 'Nose manual' : 'Manual'
  }
  // Balance can be held through a landing, but a manual carried into a jump
  // has to be pressed again.
  private manual(r: Rider, input: Controls) {
    const held = !!(input.manual || input.noseManual)
    const riding = !r.air && !r.rail
    if (!!input.noseManual !== this.balanceNose) this.balance = 0
    this.balanceNose = !!input.noseManual
    this.offGround = riding ? 0 : this.offGround + step
    this.balance = held ? this.balance + step : 0
    if (!held) this.spent = false
    else if (!riding && this.balance > this.offGround && this.offGround > 0.05) this.spent = true
    // Riding into a wall ends it too.
    if (r.bumps !== this.bumps && held) this.spent = true
    this.bumps = r.bumps
    if (this.spent) this.balance = 0
    return riding && !r.box && !r.standing && this.balance + 1e-9 >= 0.2
  }

  private onBox(r: Rider) {
    if (!r.box) return
    this.pose = r.box.pose(r.air, r.duration)
    this.label = r.box.name
    if (r.box.state !== 'slide') this.boxKept = this.boxCredited = this.boxDegrees = 0
  }
  private spinBox(r: Rider) {
    const degrees = r.box!.pose(r.air, r.duration).degrees
    const delta = degrees - this.boxDegrees
    this.boxDegrees = degrees
    const halves = (d: number) => spinPoints(d).degrees / 180
    if (delta * this.boxRun < 0) {
      this.boxKept += halves(this.boxRun)
      this.boxRun = 0
    }
    this.boxRun += delta
    while (this.boxCredited < this.boxKept + halves(this.boxRun))
      this.combo.slideTurn(++this.boxCredited)
  }
}
