import { BoxSlide, onBox, type SlideBox, type BoxMove } from './box-slide.ts'
import {
  contact,
  floorAt,
  predict,
  rollSpeed,
  slopeGravity,
  type Landing,
  type Surfaces,
} from './terrain.ts'
// Metres, seconds. A heading of zero travels down -Z. No render or input dependencies.
import {
  Cruise,
  PushCycle,
  carveRate,
  chargeTime,
  clamp,
  coast,
  gravity,
  popSpeed,
  stepOn,
  stepOnEnd,
  stepOnRoll,
  tuck,
} from './motion.ts'
import {
  Cable,
  lipFace,
  atDistance,
  entryAhead,
  entrySpeed,
  findContact,
  visibleContact,
  railGravity,
  type RailContact,
  type Hop,
  nearestDistance,
  pathOf,
  planRail,
  type Rail,
  type Approach,
} from './rails.ts'
import {
  Wall,
  along,
  cross,
  dot,
  eulerOf,
  rotate,
  tiltToward,
  turnBoard,
  turnTo,
  unit,
  wallHit,
  carryOn,
  type Attitude,
  type Vec,
} from './vert.ts'
export { clamp, type Rail }
// A boost with a target throws the rider at it, as hard as they hit the pad.
export interface Pad {
  x: number
  z: number
  y?: number
  yaw?: number
  halfWidth?: number
  halfLength?: number
  target?: Vec
}
// A moving floor. The yaw is the way it carries.
export interface Belt {
  x: number
  z: number
  yaw: number
  halfWidth: number
  halfLength: number
  low: number
  high: number
}
export const beltSpeed = 2.25
export interface Fan extends Vec {
  radius: number
}
export interface Course {
  name?: string
  // Ground above a tall drop, for the challenge that starts there.
  drops?(x: number, z: number): boolean
  walls?: Wall[]
  fans?: Fan[]
  belts?: Belt[]
  // Half gravity, for riding and for air.
  light?(x: number, z: number): boolean
  slideBox?: SlideBox
  surfaces?: Surfaces
  height(x: number, z: number): number
  halfWidth: number
  halfLength: number
  minZ?: number
  spine?: { z: number; radius: number }
  rails: Rail[]
  boosts: Pad[]
}
export interface Controls {
  turn: number
  push: number
  // A one-step release pulse. Hosts without hold input can send a tap.
  jump: boolean
  crouch?: boolean
  flip?: boolean
  grab?: boolean
  spin?: boolean
  manual?: boolean
  noseManual?: boolean
  cruise?: boolean
  exitSlide?: boolean
}
export type Move = 'Kickflip' | 'Pop shove-it' | '360 flip' | 'Backside 360' | 'Boardslide'
export const step = 1 / 120

type Award = (move: BoxMove | Move | 'Wallplant' | 'Spine transfer', value: number) => void

// Omitted in the pier game. The playground supplies independent controls
// for the reach of the planner and the fraction of steering it applies.
// flow turns on the 3A.14–3A.15 candidates: rail branches, grind boosts,
// press-to-jump with variable height, stronger air steering and softer landings.
export type RailAssist = { radius: number; strength: number; flow?: boolean }
// Seconds before a rail end where a pop earns a grind boost.
export const boostWindow = 0.3
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a))
const ease = (from: number, to: number, x: number) => {
  const t = clamp((x - from) / (to - from))
  return t * t * (3 - 2 * t)
}
// Original: jumps are never steered toward a coping. The deck has to reach it.
const open = new WeakMap<Course, Course>()
function withoutCoping(track: Course) {
  let course = open.get(track)
  if (!course) {
    const rails = track.rails.filter((r) => !('coping' in r && r.coping))
    open.set(track, (course = { ...track, rails }))
  }
  return course
}
// How the current flight began. Original mode picks automatic tricks from it.
export type Takeoff = 'roll' | 'ollie' | 'ramp' | 'vert' | 'spine' | 'rail' | 'drive' | 'pad'
// How the deck met a rail. Angles and offsets are relative to rail travel.
export type DeckContact = {
  angle: number
  offset: number
  assisted: boolean
  hop: boolean
  // Chosen in the air, a quarter second out.
  stance?: string
}
// Original mode rests off the board below this speed while braking.
const standSpeed = 1.12
const standSlope = Math.cos((29.8 * Math.PI) / 180)

export class Rider {
  // Rules measured from the reference game, for Original mode. Steering only
  // spins the board in flight, raised rails need a jump, slopes turn the board
  // and the rider tracks switch and standing. See original.ts for tricks.
  original = false
  fakie = false
  standing = false
  // The session rolls the next box stance and holds spin during somersaults.
  boxMove?: BoxMove
  spinLocked = false
  // Original: 0.25 s from a rail the grind is chosen and the board turns onto
  // it. The angle is from the rail's line, and spin keys stop counting.
  committed?: { stance: string; angle: number }
  commitTo(stance: string) {
    const plan = this.approach
    if (!plan || this.committed) return
    const angle = this.deckAhead(plan.time).angle
    this.committed = {
      stance,
      angle:
        stance === 'straight'
          ? Math.PI * Math.round(angle / Math.PI)
          : (Math.sign(Math.sin(angle)) || 1) * (Math.PI / 2),
    }
  }
  // A smooth turn that arrives 0.05 s before contact, at up to 1080°/s.
  private turnIntoCommit() {
    const plan = this.approach!
    const line = atDistance(plan.rail, plan.distance, plan.sign).yaw
    const a = wrap(this.committed!.angle - (this.yaw + this.boardSpin - line))
    const o = Math.max(plan.time - 0.05, step),
      c = this.spinRate
    const l = (3 * a - 2 * c * o) / (o * o),
      u = (c * o - 2 * a) / (o * o * o)
    const most = 6 * Math.PI * step
    const turn = clamp(c * step + l * step * step + u * step ** 3, -most, most)
    this.spinRate = turn / step
    this.boardSpin += turn
  }
  dark = false
  pops = 0
  // Set on every catch. The session clears it once it has picked a stance.
  newRail = false
  takeoff: Takeoff = 'roll'
  // The takeoff forecast ends at a wall, and how far below takeoff it lands.
  blocked = false
  drop = 0
  deck: DeckContact = { angle: 0, offset: 0, assisted: false, hop: false }
  // Rotation from steering alone. boardSpin also holds the board's heading
  // while rail assistance bends the flight path underneath it.
  turned = 0
  private input = 0
  // The line picked at takeoff and how far off center the jump would land.
  // Deck contact can come a few ticks before the predicted crossing.
  private railMiss = 0
  private railPick?: Rail
  // Hard wall hits, and how long the session says a manual has been held.
  bumps = 0
  balancing = 0
  private bumpCooldown = 0
  private wallX = 0
  private wallZ = 0
  // A wall hit in flight turns the board square to its new line.
  private squaring = false
  // Gravity for this flight, and half of it in low-gravity areas.
  g = gravity
  weight = 1
  // Riding a curved wall, and the board's own axes there and in the air off it.
  wall?: { on: Wall; s: number; t: number; phi: number }
  board?: Attitude
  private ahead?: ReturnType<typeof predict>
  private steered = 0
  private assistSide = 0
  private spineFrom?: Vec
  private spineAt = 0
  private climbed = 0
  private flatY = 0
  // An aimed launch plays a set of tricks if the rider hit the pad fast enough.
  launched?: { tricks: boolean }
  private pad?: Pad
  private padSpeed = 0
  // Seconds on a belt, up to the half second it takes to match its speed.
  private carried = 0
  private belt?: Belt
  inWind = false
  lifts = 0
  private fan?: Fan
  private windArmed = true
  // The side of the rail the rider came from. A stall drops back that way.
  private railFrom = 1
  private rest = 0
  private tricking = false
  private sinceLanding = Infinity
  private stepTime = Infinity
  assist?: RailAssist
  x: number
  y: number
  z: number
  yaw = 0
  speed = 0
  vy = 0
  lean = 0
  air = 0
  duration = 0
  move: Move | null = null
  rail: Rail | null = null
  boost = 0
  crouch = 0
  pitch = 0
  roll = 0
  compression = 0
  landingIn: number | null = null
  private predictionAge = Infinity
  private targetPitch = 0
  private targetRoll = 0
  private onPad = false
  private support?: ReturnType<typeof contact>
  box?: BoxSlide
  private chargeSpent = false
  private held = 0
  private buffered = 0
  private bufferedHold = 0
  private grace = 0
  private recentRail = 0
  private ignoredRail: Rail | null = null
  private approach?: Approach
  private locked = false
  private steerOut = 0
  private skipCatch = false
  private touchdown = 0
  private takeoffY = 0
  private highY = 0
  private riseSpeed = 0
  private hop?: Hop
  private wallCooldown = 0
  // Presentation only. The physics body follows the tangent immediately.
  railAge = 0
  catchKind: RailContact['kind'] | null = null
  railOffset = { x: 0, y: 0, z: 0, yaw: 0 }
  boardSpin = 0
  landingTwist = 0
  private gripTime = 0.3
  railStance: '50-50' | 'Boardslide' | 'Noseslide' | 'Tailslide' = '50-50'
  private spinButton = false
  private spinRate = 0
  private railFlight = false
  private inwardTime = 0
  private rimTime = 0
  private rimShift = { x: 0, y: 0, z: 0 }
  private rimState: 'hang' | 'tip' | null = null
  get hanging() {
    return this.rimState === 'hang'
  }
  get tipping() {
    return this.rimState === 'tip'
  }
  private distance = 0
  private sign = 1
  private planted = false
  private popped = false
  grinding = false
  wallTime = 0
  spine = false
  private slideTime = 0
  private sequence = 0
  private carve = 0
  private pushes = new PushCycle()
  private cruise = new Cruise()
  // Flow candidates. boosts counts timed pops off a rail end and reverts
  // counts stalls on a transition that rolled back down.
  boosts = 0
  reverts = 0
  private endTime = Infinity
  private quick = false
  private wasCrouch = false
  private get flow() {
    return !!this.assist?.flow
  }
  // True while a pop would earn a grind boost.
  get boosting() {
    return !!this.rail && this.endTime <= boostWindow
  }

  constructor(track: Course, x: number, z: number, spawnHeight = track.height(x, z)) {
    this.x = x
    this.z = z
    this.y = floorAt(track, x, z, spawnHeight + 0.15)
  }

  get railTarget() {
    return this.approach
  }
  get declinedRail() {
    return this.skipCatch
  }
  get railDirection() {
    return this.sign
  }
  get railDistance() {
    return this.distance
  }
  get railBlend() {
    return this.settle(0.1)
  }

  settle(seconds: number) {
    if (!this.rail) return 1
    const t = clamp(this.railAge / (this.catchKind === 'coping' ? seconds * 2 : seconds))
    return t * t * (3 - 2 * t)
  }

  get didPop() {
    return this.popped
  }

  get trickWindow() {
    return this.approach?.time ?? this.landingIn
  }

  get charge() {
    return clamp(this.held / chargeTime)
  }

  // The flat playground can preview a release without advancing live controls.
  previewPop(track: Course) {
    const copy = new Rider(track, this.x, this.z, this.y)
    copy.speed = this.speed
    copy.yaw = this.yaw
    copy.assist = this.assist
    copy.bufferedHold = this.flow ? chargeTime : this.held
    copy.pop(track)
    return copy
  }

  cancelJump() {
    this.chargeSpent = false
    this.held = this.buffered = this.bufferedHold = 0
  }

  // Rotation expected before contact if the player keeps steering.
  get quickSteer() {
    return this.railFlight && !!this.air
  }
  // Pitch, yaw and roll for drawing. Vertical boards have no level heading.
  get attitude() {
    return this.board && eulerOf(this.board)
  }
  spinAhead(seconds: number) {
    const rate = this.spinKey()
    const response = this.railFlight ? 30 : 10
    return (
      rate * seconds + ((this.spinRate - rate) * (1 - Math.exp(-response * seconds))) / response
    )
  }
  get steering() {
    return this.input
  }
  // Where the deck would meet the planned rail after the given time.
  deckAhead(time: number): DeckContact {
    const plan = this.approach!
    const line = atDistance(plan.rail, plan.distance, plan.sign).yaw
    return {
      angle: wrap(this.yaw + this.boardSpin + this.spinAhead(time) - line),
      offset: this.railMiss,
      assisted: true,
      hop: this.railFlight,
    }
  }
  private spinKey() {
    if (this.spinLocked) return 0
    return (Math.sign(this.input) * Math.abs(this.input) ** 1.5 * 420 * Math.PI) / 180
  }

  private aim(track: Course, target?: Rail, lift = false) {
    const heading = this.yaw
    const vx = this.speed * Math.sin(this.yaw),
      vz = -this.speed * Math.cos(this.yaw)
    const assist = this.assist
    this.approach =
      assist?.strength === 0
        ? undefined
        : planRail(
            this.original ? withoutCoping(track) : track,
            this,
            vx,
            this.vy,
            vz,
            this.ignoredRail,
            this.recentRail - 0.25,
            target,
            lift,
            this.boardSpin,
            this.spinRate,
            // Cables already advanced this tick. The last simulation step
            // before contact uses the curve one tick earlier than flight time.
            target instanceof Cable && this.approach
              ? target.forecast(Math.max(0, this.approach.time - step), step)
              : undefined,
            assist?.radius,
          )
    const plan = this.approach
    if (plan) {
      this.vy = plan.vy
      const weight = assist?.strength ?? 1
      const x = assist ? vx + (plan.vx - vx) * weight : plan.vx
      const z = assist ? vz + (plan.vz - vz) * weight : plan.vz
      this.yaw = Math.atan2(x, -z)
      this.speed = Math.hypot(x, z)
      if (this.original) this.boardSpin -= wrap(this.yaw - heading)
    }
    if (!target) {
      this.railMiss = plan?.miss ?? 0
      this.railPick = plan?.rail
    }
    if (plan) return plan
    return (this.ahead = predict(
      track,
      this.x,
      this.y,
      this.z,
      vx,
      this.vy,
      vz,
      this.reach,
      this.g,
    ))
  }

  // Low gravity keeps the rider up longer, so it looks further ahead.
  private get reach() {
    return (3 * gravity) / this.g
  }
  private foresee(track: Course) {
    if (this.airCurve || this.airPull)
      return (this.ahead = this.curvedLanding(track, this.airCurve, this.airPull))
    const vx = this.speed * Math.sin(this.yaw),
      vz = -this.speed * Math.cos(this.yaw)
    const { x, y, z } = this
    return (this.ahead = predict(track, x, y, z, vx, this.vy, vz, this.reach, this.g, !this.board))
  }

  // Original: a vertical air that would come down behind its wall bends back
  // over the bowl. It turns about the up axis at airCurve radians a second, or
  // is pulled straight back toward the bowl.
  airCurve = 0
  airPull?: { x: number; z: number }
  // Where a bent flight comes down. Only floors and curved walls count, as off
  // a wall the rider starts above its deck.
  private curvedLanding(
    track: Course,
    rate: number,
    pull?: { x: number; z: number },
  ): (Landing & { normal: Vec; v: Vec }) | undefined {
    const dt = step,
      turn = rate * dt
    let { x, y, z } = this,
      { x: vx, y: vy, z: vz } = this.velocity()
    for (let time = 0; time < this.reach; time += dt) {
      if (turn)
        [vx, vz] = [
          vx * Math.cos(turn) - vz * Math.sin(turn),
          vz * Math.cos(turn) + vx * Math.sin(turn),
        ]
      if (pull) ((vx += pull.x * dt), (vz += pull.z * dt))
      const next = { x: x + vx * dt, y: y + (vy - (this.g * dt) / 2) * dt, z: z + vz * dt }
      vy -= this.g * dt
      const v = { x: vx, y: vy, z: vz }
      const hit = wallHit(track.walls, { x, y, z }, next)
      if (hit) {
        const p = hit.wall.point(hit.s, hit.t)
        return {
          time: time + hit.fraction * dt,
          ...p,
          blocked: false,
          on: hit,
          normal: hit.wall.normal(hit.s, hit.t),
          v,
        }
      }
      const floor = floorAt(track, next.x, next.z, y + 0.05)
      if (vy < 0 && next.y <= floor) {
        const e = 0.25,
          dx =
            floorAt(track, next.x + e, next.z, floor + 0.3) -
            floorAt(track, next.x - e, next.z, floor + 0.3),
          dz =
            floorAt(track, next.x, next.z + e, floor + 0.3) -
            floorAt(track, next.x, next.z - e, floor + 0.3),
          normal = unit({ x: -dx, y: 4 * e, z: -dz })
        return { time: time + dt, x: next.x, y: floor, z: next.z, blocked: false, normal, v }
      }
      ;({ x, y, z } = next)
    }
  }

  // Original: +1 for coming down lower and over the bowl, below zero for
  // coming down behind the wall, -1 for a level deck at the same height.
  private bowlSide(land: Vec, normal: Vec, bowl: Vec) {
    const r = (land.x - this.x) * bowl.x + (land.z - this.z) * bowl.z
    const dropped = this.y - land.y > 0.5
    if (r < -0.3) return -1 - Math.min(1, (-0.3 - r) / 10)
    return !dropped && normal.y > 0.9 ? -1 : dropped ? 1 : 0
  }

  // Original: a vertical air headed behind its wall tries turning 15° to 90°
  // back toward the bowl, then up to 135°, then a pull back over the bowl,
  // and keeps whichever lands best.
  private bend(track: Course, from: Wall) {
    this.airCurve = 0
    this.airPull = undefined
    const out = from.out(from.local(this).t),
      bowl = { x: -out.x, y: 0, z: -out.z }
    const score = (land: ReturnType<Rider['curvedLanding']>, own: boolean, turn = 0) => {
      if (!land) return -Infinity
      if (Math.abs(turn) > (145 * Math.PI) / 180) return -Infinity
      const { v, normal } = land
      if (normal.y < -0.3) return -Infinity
      const into = -dot(v, normal),
        speed = Math.max(Math.hypot(v.x, v.y, v.z), 1e-3),
        along =
          Math.hypot(v.x + normal.x * into, v.y + normal.y * into, v.z + normal.z * into) / speed
      const side = this.bowlSide(land, normal, bowl)
      const ramp =
        side >= 0 &&
        normal.y <= Math.cos((15 * Math.PI) / 180) &&
        normal.y >= Math.cos((60 * Math.PI) / 180)
      return (
        (own ? 150 : 0) +
        200 * along -
        20 * Math.max(0, into) +
        1000 * Math.min(1, land.time / 0.4) +
        (ramp ? 300 : 0) +
        200 * side
      )
    }
    const own = this.curvedLanding(track, 0)
    if (own && this.bowlSide(own, own.normal, bowl) >= 0) return
    const level = { x: this.speed * Math.sin(this.yaw), z: -this.speed * Math.cos(this.yaw) }
    if (Math.hypot(level.x, level.z) <= 0.5) return
    // The way round that turns the level motion toward the bowl.
    const twist = (5 * Math.PI) / 180
    const turned = level.x * Math.cos(twist) - level.z * Math.sin(twist),
      turnedZ = level.z * Math.cos(twist) + level.x * Math.sin(twist)
    const sign = turned * bowl.x + turnedZ * bowl.z > level.x * bowl.x + level.z * bowl.z ? 1 : -1
    const time = own ? own.time : Math.max(0.3, (2 * Math.max(this.vy, 0)) / this.g)
    let best = score(own, true),
      rate = 0,
      pull: { x: number; z: number } | undefined,
      found = false
    const tryTurn = (degrees: number) => {
      const total = (sign * degrees * Math.PI) / 180
      let r = total / time,
        land = this.curvedLanding(track, r)
      // Fit the rate so the whole turn happens by the time it lands.
      for (let i = 0; i < 2 && land && Math.abs(r * land.time - total) > 1; i++)
        land = this.curvedLanding(track, (r = total / land.time))
      const value = score(land, false, land ? r * land.time : total)
      if (land && value > -Infinity && this.bowlSide(land, land.normal, bowl) > 0) found = true
      if (value > best) ((best = value), (rate = r), (pull = undefined))
    }
    for (let degrees = 15; degrees <= 90; degrees += 15) tryTurn(degrees)
    for (let degrees = 105; degrees <= 135 && !found; degrees += 15) tryTurn(degrees)
    const away = -(level.x * bowl.x + level.z * bowl.z)
    for (let extra = 1; extra <= 4 && !found; extra++) {
      const a = (2 * (Math.max(away, 0) * time + extra)) / (time * time)
      if (a > 12) break
      const p = { x: bowl.x * a, z: bowl.z * a },
        land = this.curvedLanding(track, 0, p),
        value = score(land, false)
      if (land && value > -Infinity && this.bowlSide(land, land.normal, bowl) > 0) found = true
      if (value > best) ((best = value), (rate = 0), (pull = p))
    }
    if (!rate && !pull) return
    this.airCurve = rate
    this.airPull = pull
    const land = this.curvedLanding(track, rate, pull)
    if (!land) return
    this.ahead = land
    this.duration = this.air + land.time
    this.landingIn = land.time
  }

  // Follow the actual flight, keeping the original line while it is reachable.
  // A steering correction can turn off guidance without suppressing deck contact.
  private followFlight(track: Course, turn: number, assist: RailAssist) {
    this.locked = false
    this.yaw += this.lean * (assist.flow ? 2 : 1.15) * step
    const previous = this.approach
    this.approach = undefined
    if (!assist.strength || this.planted || this.box || this.spine) return
    const dx = Math.sin(this.yaw),
      dz = -Math.cos(this.yaw)
    const vx = this.speed * dx,
      vz = this.speed * dz
    const search = (target?: Rail) =>
      planRail(
        track,
        this,
        vx,
        this.vy,
        vz,
        this.ignoredRail,
        this.recentRail - 0.25,
        target,
        false,
        this.boardSpin,
        this.spinRate,
        target instanceof Cable && previous && previous.time <= 0.25
          ? target.forecast(Math.max(0, previous.time - step), step)
          : undefined,
        assist.radius,
      )
    const plan = previous ? (search(previous.rail) ?? search()) : search()
    if (!plan) return
    // A correction opposing the player's turn would tug them back onto
    // the line. Fade that force with input, leaving physical hits available.
    const side = (plan.vx - vx) * -dz + (plan.vz - vz) * dx
    const resistance = side * turn < 0 ? Math.abs(turn) : 0
    const weight = (1 - Math.exp(-18 * assist.strength * step)) * (1 - resistance)
    if (resistance > 0.95 && Math.abs(side) > 0.5) return
    this.approach = plan
    this.duration = this.air + plan.time
    const x = vx + (plan.vx - vx) * weight
    const z = vz + (plan.vz - vz) * weight
    this.yaw = Math.atan2(x, -z)
    this.speed = Math.hypot(x, z)
  }

  // The initial correction leaves steering live. Recheck the chosen path just
  // before contact, including the capsule sweep, then hold that heading.
  private guide(track: Course, turn: number) {
    if (this.assist) return this.followFlight(track, turn, this.assist)
    // Count continuous time in one direction. Two opposite corrections
    // should not add up to a deliberate exit.
    const side = Math.abs(turn) > 0.6 && !this.original ? Math.sign(turn) : 0
    this.steerOut = side * (Math.max(0, side * this.steerOut) + step)
    if (!this.skipCatch && Math.abs(this.steerOut) + 1e-9 >= 0.1) {
      this.skipCatch = true
      this.approach = undefined
      this.predictionAge = Infinity
    }
    if (!this.approach) this.locked = false
    if (!this.locked && !this.original) this.yaw += this.lean * 1.15 * step
    if (this.approach && !this.locked && this.approach.time <= 0.25) {
      this.duration = this.air + (this.aim(track, this.approach.rail)?.time ?? 3)
      this.locked = !!this.approach
      this.predictionAge = Infinity
    }
  }

  private launch(track: Course, impulse: number, rollOff = false, lift = false) {
    this.grace = rollOff ? 0.25 : 0
    this.vy = impulse
    // Mark takeoff before the first integration, without adding a phantom tick.
    this.air = Number.EPSILON
    this.predictionAge = Infinity
    this.popped = this.planted = this.spine = false
    this.locked = false
    this.steerOut = this.touchdown = this.landingTwist = 0
    this.skipCatch = false
    this.railFlight = this.recentRail > 0.49
    this.takeoff = this.railFlight ? 'rail' : 'roll'
    this.turned = 0
    this.takeoffY = this.highY = this.y
    this.launched = undefined
    this.airCurve = 0
    this.airPull = undefined
    if (this.original) {
      this.g = gravity * this.weight
      this.leaveBelt()
    }
    const thrown = this.original && !this.railFlight && this.throwAt()
    let forecast = thrown || this.board ? this.foresee(track) : this.aim(track, undefined, lift)
    if (this.original && !thrown && !this.board && !this.railFlight)
      forecast = this.nudge(track, !rollOff) ?? forecast
    if (this.original) this.onPad = false
    this.duration = forecast?.time ?? 3
    this.blocked = !!forecast && 'blocked' in forecast && forecast.blocked
    this.drop = forecast && 'y' in forecast ? this.y - forecast.y : 0
    this.riseSpeed = Math.max(0, this.vy)
    this.locked = !!this.approach && this.approach.time <= 0.25
    this.move =
      this.duration < 0.45
        ? null
        : this.duration >= 0.95
          ? '360 flip'
          : Math.abs(this.lean) > 0.3
            ? 'Backside 360'
            : this.sequence++ % 2
              ? 'Pop shove-it'
              : 'Kickflip'
    // Reuse this sweep for surface tricks. Rails and wall hits take priority.
    return forecast && 'blocked' in forecast && !forecast.blocked ? forecast : undefined
  }

  // Original: carry the climb of the slope or rail into the jump and push
  // off along the surface normal.
  private spring(track: Course, scale = 1) {
    const offRail = this.recentRail > 0.49
    const surface =
      offRail || this.air ? undefined : contact(track, this.x, this.y, this.z, this.yaw)
    const pitch = surface?.pitch ?? (offRail ? this.pitch : 0)
    const impulse = popSpeed(this.bufferedHold, this.recentRail > 0) * scale
    const speed = this.speed
    const boost = surface && this.onPad && !this.pad?.target ? 4.5 : 0
    const kicker = !!surface && this.kickerAhead(track, pitch)
    const lift =
      boost +
      (this.air ? this.vy : speed * Math.sin(pitch)) +
      impulse * (surface && !kicker ? Math.cos(pitch) : 1)
    this.speed = Math.max(
      0,
      speed * Math.cos(pitch) - (surface && !kicker ? impulse * Math.sin(pitch) : 0),
    )
    this.buffered = 0
    const landing = this.launch(track, scale < 1 ? Math.max(impulse, lift) : lift, false, true)
    const up = surface ? Math.cos(surface.pitch) * Math.cos(surface.roll) : 1
    if (!this.railFlight && !this.launched)
      this.takeoff = up >= 0.9 ? 'ollie' : up >= 0.7 || lift <= 1.5 ? 'ramp' : 'vert'
    this.popped = true
    this.pops++
    return landing
  }

  private pop(track: Course, incline = 0) {
    if (this.original) return this.spring(track)
    const impulse = popSpeed(this.bufferedHold, this.recentRail > 0)
    this.buffered = 0
    const landing = this.launch(
      track,
      impulse + Math.max(0, incline) * this.speed * 0.35,
      false,
      true,
    )
    this.popped = true
    return landing
  }

  // Friction, kicks and tucking, the same on the floor and on a wall.
  private propel(track: Course, input: Controls, pitch: number, level: number) {
    const dz = -Math.cos(this.yaw)
    const incline = Math.tan(pitch)
    const brake = input.push < 0
    const target = input.cruise ? this.cruise.target : 0
    if (brake || this.speed < 1.5 || this.speed > target)
      this.speed = coast(this.speed, step, brake, this.crouch, clamp(this.boost / 1.5))
    if (brake) this.stepTime = Infinity
    const stepping = this.stepTime < stepOnRoll
    if (stepping) {
      this.speed = stepOn(this.speed, this.stepTime, step)
      this.stepTime += step
    }
    this.speed = this.pushes.advance(
      this.speed,
      input.push,
      step,
      brake ||
        !!input.crouch ||
        stepping ||
        this.standing ||
        // No kicks in a manual, just after landing or on a steep wall.
        (this.original && (this.balancing > 0 || this.sinceLanding < 0.25 || level < 0.7)),
      target || 15,
    )
    if (this.balancing) this.speed *= Math.exp(-0.075 * clamp(this.balancing / 0.6) * step)
    const pad = this.wall
      ? undefined
      : track.boosts.find((p) => {
          if (p.yaw === undefined)
            return Math.abs(p.x - this.x) < 1.5 && Math.abs(p.z - this.z) < 1.6
          const x = this.x - p.x,
            z = this.z - p.z,
            s = Math.sin(p.yaw),
            c = Math.cos(p.yaw)
          return (
            Math.abs(x * c + z * s) < (p.halfWidth ?? 1.5) &&
            Math.abs(x * s - z * c) < (p.halfLength ?? 1.6)
          )
        })
    if (pad && pad !== this.pad) this.padSpeed = this.speed
    this.pad = pad
    this.onPad =
      !!pad &&
      (this.original || dz <= -Math.SQRT1_2) &&
      this.speed > 0.3 &&
      this.y - (pad.y ?? track.height(this.x, this.z)) < (pad.target ? 4 : 0.15)
    if (this.onPad) this.boost = 2.5
    if (
      !brake &&
      input.push === 0 &&
      !input.manual &&
      !input.noseManual &&
      this.held >= 0.25 &&
      this.stepTime >= stepOnEnd &&
      Math.abs(incline) <= Math.sqrt(3)
    )
      this.speed = tuck(this.speed, step)
  }

  private ride(track: Course, input: Controls) {
    const dx = Math.sin(this.yaw),
      dz = -Math.cos(this.yaw)
    const { pitch, roll } = contact(track, this.x, this.y, this.z, this.yaw)
    const incline = Math.tan(pitch)
    this.propel(track, input, pitch, Math.cos(pitch) * Math.cos(roll))
    if (Math.cos(pitch) * Math.cos(roll) > 0.97) this.flatY = this.y
    if (this.buffered) {
      const hit = this.pop(track, incline)
      if (
        hit &&
        track.slideBox &&
        Math.abs(pitch) < 0.1 &&
        this.speed > 1.5 &&
        onBox(track.slideBox, hit.x, hit.y, hit.z)
      ) {
        this.box = new BoxSlide(input, this.boxMove)
        this.move = null
      }
    } else if (pitch > 0.1 && this.speed > 6.5) {
      const spine = track.spine
      if (
        spine &&
        Math.abs(this.x) < 0.18 &&
        this.x * dx <= 0 &&
        Math.abs(dx) > 0.8 &&
        Math.abs(this.z - spine.z) < 1.5
      ) {
        // Clear the last few centimetres of the rising lip, then check that
        // the first touchdown will be inside the opposite bowl.
        const angle = Math.atan(Math.max(1.26, incline))
        const forward = this.speed * Math.cos(angle)
        const lift = this.speed * Math.sin(angle)
        const hit = predict(track, this.x, this.y, this.z, forward * dx, lift, forward * dz)
        if (
          hit &&
          !hit.blocked &&
          Math.hypot(hit.x - Math.sign(dx) * spine.radius, hit.z - spine.z) < spine.radius - 0.5
        ) {
          this.speed = forward
          this.launch(track, lift, true)
          this.takeoff = 'spine'
          this.spine = true
          return pitch
        }
      }
      // Estimate curvature over the nose clearance. Release when the ground
      // turns away faster than gravity can keep the board in contact.
      const ahead = 0.3
      const behind = floorAt(track, this.x - dx * ahead, this.z - dz * ahead, this.y + 0.6)
      const incoming = Math.atan2(this.y - behind, ahead)
      const next = floorAt(track, this.x + dx * ahead, this.z + dz * ahead, this.y + 0.6)
      const curvature = ((incoming - Math.atan2(next - this.y, ahead)) * Math.cos(incoming)) / ahead
      const toe = floorAt(track, this.x + dx * 0.08, this.z + dz * 0.08, this.y + 0.2)
      if (
        incoming > 0.1 &&
        this.speed ** 2 * curvature > slopeGravity * Math.cos(incoming) &&
        toe < this.y + Math.tan(incoming) * 0.06
      ) {
        const lift = this.absorb(track, this.speed * Math.sin(incoming), incoming)
        this.speed *= Math.cos(incoming)
        this.launch(track, lift, true)
        if (Math.cos(incoming) < 0.7 && lift > 1.5) this.takeoff = 'vert'
      }
    }
    return pitch
  }

  private slideBox(track: Course, input: Controls, turn: number, land: Award) {
    const box = track.slideBox
    const slide = this.box!
    const next = this.speed * step
    const x = this.x + Math.sin(this.yaw) * next,
      z = this.z - Math.cos(this.yaw) * next
    if (
      !box ||
      !onBox(box, x, this.y, z) ||
      this.speed <= 1.5 ||
      this.buffered ||
      input.push < 0 ||
      input.exitSlide
    ) {
      if (!this.buffered) {
        this.bufferedHold = this.held
        this.chargeSpent = this.held > 0
        this.held = 0
      }
      slide.state = 'exit'
      this.pop(track)
      this.move = null
      return
    }
    this.speed = Math.max(0, this.speed - 2 * step)
    this.travel(track, 0, 0)
    if (this.air || !onBox(box, this.x, this.y, this.z)) {
      this.box = undefined
      return
    }
    if (slide.ride(turn, step)) land(slide.name, 50)
  }

  private pose(track: Course) {
    this.compression = Math.max(0, this.compression - step / 0.24)
    if (!this.air) {
      this.landingIn = null
      if (!this.rail && !this.wall) {
        const surface = this.support ?? contact(track, this.x, this.y, this.z, this.yaw)
        const response = 1 - Math.exp(-step * 35)
        this.pitch += (surface.pitch - this.pitch) * response
        this.roll += (surface.roll - this.roll) * response
      }
      return
    }
    this.predictionAge += step
    if (this.locked && this.approach) {
      const { time, rail, distance, sign } = this.approach
      this.landingIn = time
      this.targetPitch = atDistance(rail, distance, sign).pitch
      this.targetRoll = 0
    } else if (this.predictionAge >= 0.04) {
      this.predictionAge = 0
      const hit = this.foresee(track)
      this.landingIn = hit && !hit.blocked ? hit.time : null
      if (hit?.on) {
        // Meet a curved wall nose up or nose down, whichever way it is crossed.
        const { wall, s, t } = hit.on
        const slope = Math.min(1.3, wall.slope(s)),
          off = this.yaw + this.boardSpin - wall.yaw(t)
        this.targetPitch = Math.atan(Math.tan(slope) * Math.cos(off))
        this.targetRoll = -Math.atan(Math.tan(slope) * Math.sin(off))
      } else if (hit && !hit.blocked) {
        const surface = contact(track, hit.x, hit.y, hit.z, this.yaw)
        this.targetPitch = surface.pitch
        this.targetRoll = surface.roll
      }
    } else if (this.landingIn !== null) this.landingIn = Math.max(0, this.landingIn - step)
    if (this.landingIn === null || this.landingIn > 0.6) return
    const fraction = step / Math.max(step, this.landingIn - 0.06)
    const limit = Math.PI * 2 * step
    this.pitch += clamp((this.targetPitch - this.pitch) * fraction, -limit, limit)
    this.roll += clamp((this.targetRoll - this.roll) * fraction, -limit, limit)
  }

  // Clip each attempted displacement to the first contact. Remove inward
  // velocity so glancing hits continue along the wall on the next step.
  private displace(track: Course, dx: number, dy: number, dz: number) {
    const hit = track.surfaces?.sweep(this.x, this.y, this.z, dx, dy, dz)
    let fraction = 1
    if (hit) {
      this.approach = undefined
      this.spine = false
      fraction = Math.max(0, hit.fraction - 0.0001)
      if (hit.ny < -0.5 && dy > 0) this.vy = Math.min(0, this.vy)
      else {
        const length = Math.hypot(hit.nx, hit.nz)
        if (length > 1e-5) {
          const nx = hit.nx / length,
            nz = hit.nz / length
          const vx = Math.sin(this.yaw) * this.speed,
            vz = -Math.cos(this.yaw) * this.speed
          const into = Math.min(0, vx * nx + vz * nz)
          // Original plants only from a jump off the ground, as often as
          // there is a fresh wall to push off.
          const fresh = this.original
            ? (this.takeoff === 'ollie' || this.takeoff === 'ramp') && this.freshWall(nx, nz)
            : !this.planted && this.wallCooldown <= 0
          if (
            this.air &&
            this.popped &&
            fresh &&
            Math.abs(hit.ny) < 0.2 &&
            this.speed >= 2 &&
            -into >= this.speed * 0.4 &&
            this.y > floorAt(track, this.x, this.z, this.y) + 0.15
          ) {
            this.wallCooldown = 0.5
            this.planted = true
            this.wallTime = 0.15
            this.speed *= 0.8
            const before = this.yaw
            this.yaw = Math.atan2(vx - 2 * into * nx, -vz + 2 * into * nz)
            if (this.original) this.leaveWall(before + this.boardSpin)
            this.vy = Math.max(0, this.vy)
            this.move = null
            this.wallX = nx
            this.wallZ = nz
            if (this.original) this.replan(track)
          } else if (
            this.original &&
            this.speed >= (this.air ? 2 : 0.8) &&
            -into > this.speed * 0.3 &&
            this.freshWall(nx, nz)
          )
            this.hitWall(track, vx, vz, nx, nz)
          else {
            this.speed = Math.hypot(vx - into * nx, vz - into * nz)
            if (this.speed > 0.01) this.yaw = Math.atan2(vx - into * nx, -vz + into * nz)
          }
        }
        if (this.rail) {
          this.clearRim()
          this.rail = null
          this.launch(track, 0, true)
        }
      }
      this.predictionAge = Infinity
    }
    this.x += dx * fraction
    this.z += dz * fraction
    this.y += dy * fraction
    // Rest a centimetre off the wall, so rolling along it is not another hit.
    if (hit && this.original && Math.abs(hit.ny) < 0.5) {
      this.x += hit.nx * 0.01
      this.z += hit.nz * 0.01
    } else if (hit && this.original && hit.ny > 0 && this.air) {
      // Caught on the edge of a deck. Slide off instead of hanging there.
      const off = 0.03 / (Math.hypot(hit.nx, hit.nz) || 1)
      this.x += hit.nx * off
      this.z += hit.nz * off
    }
    return !hit
  }

  private freshWall(nx: number, nz: number) {
    return this.wallCooldown <= 0 || nx * this.wallX + nz * this.wallZ <= Math.cos(Math.PI / 6)
  }

  // Original: a wallplant starts a new line, which can meet a rail.
  private replan(track: Course) {
    this.spinRate = 0
    const forecast = this.aim(track)
    this.duration = this.air + (forecast?.time ?? 3)
    this.blocked = !!forecast && 'blocked' in forecast && forecast.blocked
    this.locked = !!this.approach && this.approach.time <= 0.25
  }

  // Original: a hard hit turns the rider along the wall and keeps some pace,
  // even head on. With no room either way the rider turns back out.
  private hitWall(track: Course, vx: number, vz: number, nx: number, nz: number) {
    const speed = this.speed,
      into = vx * nx + vz * nz,
      share = -into / speed
    const along = Math.hypot(vx - into * nx, vz - into * nz)
    const kept = clamp(speed / 2, 2, 8) * share ** 2
    const pace = Math.max(along, kept)
    const room = (x: number, z: number, reach: number) =>
      reach *
      (track.surfaces?.sweep(
        this.x + nx * 0.05,
        this.y,
        this.z + nz * 0.05,
        x * reach,
        0,
        z * reach,
      )?.fraction ?? 1)
    let way: [number, number] | undefined
    if (along >= 1.5) {
      way = [(vx - into * nx) / along, (vz - into * nz) / along]
      const need = Math.max(2, pace * 0.4)
      if (share >= 0.5 && room(...way, need) < need) way = undefined
    }
    if (!way) {
      const left = room(-nz, nx, 6),
        right = room(nz, -nx, 6)
      if (Math.max(left, right) >= 2) way = left >= right ? [-nz, nx] : [nz, -nx]
      else if (room(nx, nz, 1.5) >= 1.5) way = [nx, nz]
    }
    this.wallCooldown = 0.3
    this.wallX = nx
    this.wallZ = nz
    if (-into >= 3 && this.bumpCooldown <= 0) {
      this.bumps++
      this.bumpCooldown = 1
    }
    this.speed = way ? (way[0] * vx + way[1] * vz < 0 ? kept : pace) : 0
    if (!way) return
    const yaw = Math.atan2(way[0], -way[1])
    let turn = wrap(yaw - this.yaw)
    this.yaw = yaw
    if (this.air) {
      this.boardSpin -= turn
      this.squaring = true
      return
    }
    // Past 100 degrees the board rolls away backward instead of turning.
    if (Math.abs(turn) > (100 * Math.PI) / 180) {
      this.fakie = !this.fakie
      turn -= Math.sign(turn) * Math.PI
    }
    this.landingTwist = -turn
    this.gripTime = 0
  }

  private travel(track: Course, pitch: number, push: number) {
    const dx = Math.sin(this.yaw),
      dz = -Math.cos(this.yaw)
    const riding = !this.air && !this.rail
    const distance = this.speed * step * (riding ? Math.cos(pitch) : 1)
    const vertical = this.air ? (this.vy - (this.g * step) / 2) * step : 0
    const slices = Math.max(1, Math.ceil(Math.hypot(distance, vertical) / 0.08))
    const stride = distance / slices
    const startY = this.y
    for (let i = 0; i < slices; i++) {
      const ground = floorAt(track, this.x + dx * stride, this.z + dz * stride, this.y + 0.15)
      // Flow treats a sudden rise in the height field as a wall, not a step.
      if (this.flow && !this.rail && ground - this.y > 0.25) {
        this.bump(track, this.x + dx * stride, this.z + dz * stride)
        break
      }
      const drop = riding && this.y - ground > 0.15
      const dy = riding && !drop ? ground - this.y : vertical / slices
      if (!this.displace(track, dx * stride, dy, dz * stride)) break
      if (drop) {
        this.launch(track, this.absorb(track, this.speed * Math.sin(pitch), pitch), true)
        break
      }
      if (this.air && this.y <= ground) break
    }
    if (riding && !this.air) {
      const next = contact(track, this.x, this.y, this.z, this.yaw)
      this.support = next
      const rise = this.y - startY
      // A rider actively pushing uphill gets extra traction at walking speed.
      // Without this the start of a stroke cannot overcome a steep bank.
      const assist = push > 0 && rise > 0 ? clamp(1 - this.speed / 5) : 0
      this.speed = rollSpeed(
        this.speed,
        this.original ? this.credit(rise, pitch, next.roll) : rise * (1 - assist),
        pitch,
        next.pitch,
        push < 0 ? 1 : this.lean,
        this.weight,
      )
      if (this.onPad && this.original) {
        this.speed = Math.max(this.speed, Math.min(20, this.speed + 60 * step))
      } else if (this.onPad) {
        const forward = -dz * this.speed
        const accelerated = Math.min(20, forward + 60 * step)
        if (accelerated > forward) {
          this.yaw = Math.atan2(dx * this.speed, accelerated)
          this.speed = Math.hypot(dx * this.speed, accelerated)
        }
      }
    }
    const side = Math.abs(this.x) > track.halfWidth,
      end = this.z < (track.minZ ?? -track.halfLength) || this.z > track.halfLength
    if (side || end) {
      this.x = clamp(this.x, -track.halfWidth, track.halfWidth)
      this.approach = undefined
      this.spine = false
      this.z = clamp(this.z, track.minZ ?? -track.halfLength, track.halfLength)
      this.yaw = Math.atan2(side ? -dx : dx, end ? dz : -dz)
      this.speed *= 0.88
    }
  }

  // Reflect off a ledge or platform side, using the height-field gradient
  // across the step as the wall normal.
  private bump(track: Course, x: number, z: number) {
    const e = 0.3
    const gx = track.height(x + e, z) - track.height(x - e, z)
    const gz = track.height(x, z + e) - track.height(x, z - e)
    const length = Math.hypot(gx, gz)
    const dx = Math.sin(this.yaw),
      dz = -Math.cos(this.yaw)
    const nx = length ? -gx / length : -dx,
      nz = length ? -gz / length : -dz
    const vx = dx * this.speed,
      vz = dz * this.speed
    const into = vx * nx + vz * nz
    if (into >= 0) return
    const rx = vx - 2 * into * nx,
      rz = vz - 2 * into * nz
    this.speed = Math.hypot(rx, rz) * 0.7
    if (this.speed > 0.01) this.yaw = Math.atan2(rx, -rz)
    this.approach = undefined
    this.predictionAge = Infinity
  }

  // Flow: gravity across the heading turns the board toward the fall line,
  // so a carve up a bank comes back down. A stall facing uphill reverts.
  private fallLine(track: Course) {
    const e = 0.1,
      ceiling = this.y + 0.3
    const center = floorAt(track, this.x, this.z, ceiling)
    const sample = (x: number, z: number) => {
      const h = floorAt(track, this.x + x, this.z + z, ceiling)
      return Math.abs(h - center) > 0.25 ? center : h
    }
    const gx = (sample(e, 0) - sample(-e, 0)) / (2 * e)
    const gz = (sample(0, e) - sample(0, -e)) / (2 * e)
    const slope = Math.hypot(gx, gz)
    if (slope < 0.05) return
    const s = Math.sin(this.yaw),
      c = Math.cos(this.yaw)
    const uphill = gx * s - gz * c
    const across = -(gx * c + gz * s)
    const pull = (slopeGravity * across) / Math.sqrt(1 + slope * slope)
    this.yaw += clamp(pull / Math.max(this.speed, 1.5), -4, 4) * step
    if (this.speed < 0.4 && uphill > 0.12) {
      this.yaw += Math.PI
      this.speed = 0.4
      this.reverts++
    }
  }

  // Original: at low speed the board swings to the fall line, and a slow climb
  // on a steep wall peels along it. A stall facing uphill rolls back switch.
  private followSlope(track: Course) {
    const e = 0.1,
      ceiling = this.y + 0.3
    const center = floorAt(track, this.x, this.z, ceiling)
    const sample = (x: number, z: number) => {
      const h = floorAt(track, this.x + x, this.z + z, ceiling)
      return Math.abs(h - center) > 0.25 ? center : h
    }
    const gx = (sample(e, 0) - sample(-e, 0)) / (2 * e)
    const gz = (sample(0, e) - sample(0, -e)) / (2 * e)
    const grade = Math.hypot(gx, gz)
    if (grade < 0.1) return
    const slope = (Math.atan(grade) * 180) / Math.PI
    this.yaw += this.swing(this.yaw - Math.atan2(gx, -gz), Math.atan(grade))
  }

  // The turn gravity adds to a heading measured from straight uphill.
  private swing(off: number, angle: number) {
    const slope = (angle * 180) / Math.PI,
      grade = Math.tan(Math.min(angle, 1.5))
    const climb = Math.cos(off)
    // Nobody rests on a slope too steep to stand on.
    if (climb * grade < (slope > 30 ? 0.12 : -0.05)) this.speed = Math.max(this.speed, 0.3)
    if (this.speed < 0.3 && climb * grade > 0.12) {
      this.speed = 0.3
      this.fakie = !this.fakie
      this.reverts++
      return Math.PI
    }
    const from = off
    const toward = (target: number, rate: number) => {
      const limit = ((rate * Math.PI) / 180) * step
      off += clamp(wrap(target - off), -limit, limit)
    }
    toward(
      climb > 0 ? 0 : Math.PI,
      90 * ease(15, 45, slope) * (1 - ease(0, 6, this.speed)) * (1 - clamp(Math.abs(this.lean))),
    )
    const across = Math.sin(off)
    if (climb > 0 && Math.abs(across) > 0.02)
      toward(
        (Math.sign(across) * Math.PI) / 2,
        150 * ease(30, 60, slope) * (1 - ease(0, 4, this.speed)) * clamp(2.5 * Math.abs(across)),
      )
    return off - from
  }

  // Original: steering turns the board around to face the way out, which counts
  // as a spin. Without steering, a square wallplant rolls away switch.
  private leaveWall(heading: number) {
    const steering = Math.abs(this.input) > 0.05
    const switched = !steering && Math.cos(this.yaw - heading) < 0
    if (switched) this.fakie = !this.fakie
    let turn = wrap(this.yaw + (switched ? Math.PI : 0) - heading)
    if (steering && Math.abs(turn) > (150 * Math.PI) / 180 && turn * this.input < 0)
      turn += Math.sign(this.input) * 2 * Math.PI
    this.turned += turn
    this.boardSpin = 0
  }

  // Original: resting or braking to a stop puts a foot down. Push runs back
  // onto the board. A jump from here is a standing trick.
  private trackStanding(track: Course, input: Controls) {
    this.sinceLanding += step
    const surface = contact(track, this.x, this.y, this.z, this.yaw)
    const level = Math.cos(surface.pitch) * Math.cos(surface.roll) >= standSlope
    if (input.push > 0 || this.speed > standSpeed) this.tricking = false
    if (this.standing) {
      if (input.push > 0 || !level) {
        this.standing = false
        if (input.push > 0) this.stepTime = 0
      } else if (this.buffered) {
        this.standing = false
        this.tricking = true
        this.bufferedHold = 0
      } else this.speed = Math.max(0, this.speed - 3 * step)
      return
    }
    const still = !input.push && !input.crouch && this.speed <= (this.tricking ? standSpeed : 0.15)
    this.rest = still ? this.rest + step : 0
    if (
      level &&
      !this.buffered &&
      this.sinceLanding >= 0.4 &&
      ((input.push < 0 && this.speed <= standSpeed) || this.rest >= (this.tricking ? 0.15 : 0.5))
    ) {
      this.standing = true
      this.tricking = false
      this.rest = 0
    }
  }

  private clearRim() {
    this.rimState = null
    this.inwardTime = this.rimTime = 0
    this.rimShift.x = this.rimShift.y = this.rimShift.z = 0
  }

  // Hold into the bowl to roll over the lip. A slow brake stall balances
  // briefly first. Jump interrupts either phase through the normal pop path.
  private lipOf(
    track: Course,
    rail: Rail,
    foot: Vec & { yaw: number },
  ):
    | (NonNullable<ReturnType<typeof lipFace>> & { on?: { wall: Wall; s: number; t: number } })
    | undefined {
    if (!('walls' in rail && rail.walls)) return lipFace(track, foot)
    // On a spine, fall back to the side the rider came from.
    const sideOf = (w: Wall) => {
      const out = w.out(w.local(foot).t)
      return -(out.x * Math.cos(foot.yaw) + out.z * Math.sin(foot.yaw)) > 0 ? 1 : -1
    }
    // A lip that runs round a corner has a wall for each stretch.
    const here = (w: Wall) => {
      const t = w.local(foot).t
      return t >= -0.01 && t <= w.shape.length + 0.01
    }
    const wall =
      rail.walls.find((w) => sideOf(w) === this.railFrom && here(w)) ??
      rail.walls.find((w) => sideOf(w) === this.railFrom) ??
      rail.walls.find(here) ??
      rail.walls[0]
    const s = wall.reach - 0.3,
      t = clamp(wall.local(foot).t, 0, wall.shape.length)
    return {
      side: sideOf(wall),
      slope: wall.slope(wall.reach),
      target: wall.point(s, t),
      on: { wall, s, t },
    }
  }

  private followRim(track: Course, turn: number, brake: boolean) {
    const pivot = atDistance(this.rail!, this.distance, this.sign)
    const face = this.lipOf(track, this.rail!, pivot)
    if (!face) {
      this.clearRim()
      return
    }
    this.inwardTime = turn * face.side > 0.6 ? this.inwardTime + step : 0
    if (this.original) {
      // The roll-in is automatic once the grind slows down.
      if (!this.rimState && this.railAge >= 0.6 && this.speed <= 5) this.rimState = 'tip'
    } else if (!this.rimState && this.railAge >= 0.2) {
      if (brake && this.speed <= 2.5 && !this.held) this.rimState = 'hang'
      else if (this.inwardTime >= 0.12) this.rimState = 'tip'
    }
    if (!this.rimState) return
    this.rimTime += step
    if (this.hanging) {
      this.speed = 0
      const angle = 1.5 * this.rimTime ** 2
      this.roll = -face.side * angle
      const shift = angle / face.slope
      if (angle < Math.PI / 18) {
        this.displace(
          track,
          pivot.x + (face.target.x - pivot.x) * shift - this.x,
          pivot.y + (face.target.y - pivot.y) * shift - this.y,
          pivot.z + (face.target.z - pivot.z) * shift - this.z,
        )
        return
      }
      this.rimState = 'tip'
      this.rimTime = Math.sqrt(angle / 6)
    }
    const tilt = 6 * this.rimTime ** 2
    this.roll = -face.side * Math.min(tilt, face.slope)
    if (tilt < face.slope) {
      const progress = tilt / face.slope
      this.rimShift.x = (face.target.x - pivot.x) * progress
      this.rimShift.y = (face.target.y - pivot.y) * progress
      this.rimShift.z = (face.target.z - pivot.z) * progress
      return
    }
    // Combine along-rim momentum with the downslope component on the
    // inclined surface. Yaw is the direction of the horizontal projection.
    const drop = 4 + 0.25 * Math.sqrt(24 * face.slope)
    if (face.on) {
      const { wall, s, t } = face.on
      const way = Math.sin(this.yaw - wall.yaw(t)) > 0 ? 1 : -1
      this.ignoredRail = this.rail
      this.rail = null
      this.recentRail = 0.75
      this.clearRim()
      this.lean = 0
      this.mount(wall, s, t, -drop, way * this.speed)
      return
    }
    this.yaw += Math.atan2(face.side * drop * Math.cos(face.slope), this.speed)
    this.speed = Math.hypot(this.speed, drop)
    Object.assign(this, face.target)
    this.ignoredRail = this.rail
    this.rail = null
    this.recentRail = 0.75
    this.clearRim()
    this.lean = 0
    this.support = contact(track, this.x, this.y, this.z, this.yaw)
    this.pitch = this.support.pitch
    this.roll = this.support.roll
  }

  private leaveRail(track: Course, turn: number) {
    const rail = this.rail!
    const inward =
      'coping' in rail && rail.coping
        ? this.lipOf(track, rail, atDistance(rail, this.distance, this.sign))?.side
        : undefined
    const stall = !this.buffered
    const side = Math.abs(turn) > 0.3 ? Math.sign(turn) : inward
    // A pop in the last moments of a rail carries extra speed into the next line.
    if (this.flow && !stall && this.endTime <= boostWindow) {
      this.speed = Math.max(this.speed, Math.min(14, this.speed + 1.5))
      this.boosts++
    }
    this.endTime = Infinity
    this.clearRim()
    if (!stall && !side) {
      this.hop = {
        rail,
        height: this.y,
        speed: this.speed,
        charge: clamp(this.bufferedHold / chargeTime),
      }
    } else {
      this.ignoredRail = rail
      // Stalled riders need a short lateral hop even with no input.
      const kick =
        (side ?? (this.original ? this.railFrom : 1)) * (stall ? 1.5 : side === inward ? 2.4 : 3)
      if (rail instanceof Cable)
        rail.kick(this.x, this.z, Math.cos(this.yaw) * kick, Math.sin(this.yaw) * kick, false)
      const turned = Math.atan2(kick, this.speed)
      this.yaw += turned
      if (this.original) this.boardSpin = -turned
      this.speed = Math.hypot(kick, this.speed)
    }
    this.rail = null
    if (stall && this.original) this.spring(track, 0.5)
    else if (stall) this.launch(track, popSpeed(0, true) * 0.5)
    else this.pop(track)
  }

  // Original: running out of rail pops a quarter-height hop. A powered rail
  // throws a full one, and coping turns the rider into the bowl.
  private runOff(track: Course, rail: Rail, drive: boolean) {
    this.bufferedHold = this.held
    if (drive) {
      this.chargeSpent = this.held > 0
      this.held = 0
      this.spring(track)
      this.takeoff = 'drive'
      return
    }
    const coping = 'coping' in rail && rail.coping
    const side = coping
      ? this.lipOf(track, rail, { x: this.x, y: this.y, z: this.z, yaw: this.yaw })?.side
      : undefined
    if (side) this.yaw += (side * 35 * Math.PI) / 180
    if (this.railAge >= 0.2 || this.dark) this.spring(track, 0.5)
    else this.launch(track, this.speed * Math.sin(this.pitch))
  }

  private slide(track: Course, brake: boolean, turn: number, land: Award) {
    const rail = this.rail!
    const path = pathOf(rail)
    if (rail instanceof Cable) this.distance = Math.min(this.distance, path.length)
    let pose = atDistance(rail, this.distance, this.sign)
    this.railAge += step
    const drive =
      'drive' in rail && rail.drive && this.sign > 0 && this.distance >= rail.drive.from
        ? rail.drive
        : null
    const pull = railGravity * this.weight
    const grade = pull * Math.sin(pose.pitch)
    const coping = 'coping' in rail && !!rail.coping
    const drag = this.original && coping ? (this.tipping ? 0 : 2) : this.grinding ? 0.25 : 1.2
    const prior = this.speed
    this.speed = Math.max(0, this.speed - (drag + grade + (brake ? 12 : 0)) * step)
    if (!brake && drive) {
      this.speed =
        prior < drive.speed
          ? Math.min(drive.speed, prior + drive.acceleration * step)
          : Math.max(drive.speed, this.speed)
    } else if (!brake && rail instanceof Cable) {
      this.speed += clamp(rail.pace - this.speed, -20 * step, 20 * step)
    }
    if (this.speed > 22) this.speed = Math.max(22, this.speed - 20 * step)
    if (coping) {
      this.followRim(track, turn, brake)
      if (!this.rail || this.hanging) return
    }
    if (this.speed < 0.25 && grade > pull * 0.05 && !brake) {
      this.sign *= -1
      this.speed = 0.25
      if (this.original) {
        this.fakie = !this.fakie
        this.railFrom *= -1
      }
    } else if (
      !this.tipping &&
      this.speed < 1.5 &&
      // A slow coping grind is about to roll in, so it never stalls.
      !(this.original && coping && this.lipOf(track, rail, pose)) &&
      (brake || (grade <= pull * 0.05 && grade >= -drag)) &&
      this.railAge > 0.2
    ) {
      this.leaveRail(track, turn)
      return
    }
    let travel = this.speed * step
    while (travel > 1e-9) {
      pose = atDistance(rail, this.distance, this.sign)
      const delta = Math.min(travel, pose.remaining)
      if (delta <= 1e-10) break
      this.distance = clamp(this.distance + this.sign * delta, 0, path.length)
      const next = atDistance(rail, this.distance, this.sign)
      this.yaw = next.yaw
      this.pitch = next.pitch
      if (!this.tipping) this.roll = 0
      const offset = this.rimShift
      if (
        !this.displace(
          track,
          next.x + offset.x - this.x,
          next.y + offset.y - this.y,
          next.z + offset.z - this.z,
        )
      )
        return
      travel -= delta
    }
    if (!this.speed && this.tipping) {
      this.displace(
        track,
        pose.x + this.rimShift.x - this.x,
        pose.y + this.rimShift.y - this.y,
        pose.z + this.rimShift.z - this.z,
      )
      return
    }
    this.slideTime += step
    if (this.slideTime >= 0.25) {
      land('Boardslide', 50)
      this.slideTime -= 0.25
    }
    const remaining = this.sign > 0 ? path.length - this.distance : this.distance
    this.endTime = Infinity
    if (this.flow && remaining <= boostWindow * this.speed + 1e-8) {
      const next = this.branch(track, rail, turn)
      if (next) {
        if (remaining <= 1e-8) {
          this.rail = next.rail
          this.distance = next.distance
          this.sign = next.sign
          this.catchKind = 'roll'
          return
        }
      } else this.endTime = remaining / Math.max(0.1, this.speed)
    }
    if (remaining <= 1e-8) {
      this.clearRim()
      this.ignoredRail = rail
      this.rail = null
      if (this.original) this.runOff(track, rail, !!drive && !brake)
      else if (drive && !brake) {
        this.bufferedHold = this.held
        this.chargeSpent = this.held > 0
        this.held = 0
        this.pop(track)
      } else
        this.launch(
          track,
          rail instanceof Cable ? popSpeed(0, true) * 0.5 : this.flow ? 3 : 4,
          true,
        )
    }
  }

  // A rail that starts where this one ends continues the grind. At a fork,
  // neutral input takes the straightest branch and steering picks a side.
  private branch(track: Course, rail: Rail, turn: number) {
    const end = atDistance(rail, this.sign > 0 ? pathOf(rail).length : 0, this.sign)
    let best: { rail: Rail; distance: number; sign: number } | undefined,
      score = -Infinity
    for (const next of track.rails) {
      if (next === rail || next instanceof Cable) continue
      const length = pathOf(next).length
      for (const sign of [1, -1]) {
        const distance = sign > 0 ? 0 : length
        const p = atDistance(next, distance, sign)
        if (Math.hypot(p.x - end.x, p.y - end.y, p.z - end.z) > 0.2) continue
        if (Math.cos(p.yaw - end.yaw) < 0.7) continue
        const bend = wrap(
          atDistance(next, clamp(distance + sign * 2.5, 0, length), sign).yaw - end.yaw,
        )
        const value = -Math.abs(bend) + 2 * clamp(turn, -1, 1) * bend
        if (value > score) {
          score = value
          best = { rail: next, distance, sign }
        }
      }
    }
    return best
  }

  private latch(hit: RailContact) {
    const { rail, distance, sign } = hit
    const p = atDistance(rail, distance, sign)
    // The deck can land square, broadside or on a tip. Keep the
    // movement tangent independent of that pose.
    const boardAngle = this.yaw + this.boardSpin - p.yaw
    const side = Math.sin(boardAngle)
    const lateral = (this.x - p.x) * Math.cos(p.yaw) + (this.z - p.z) * Math.sin(p.yaw)
    this.railStance =
      Math.abs(side) < Math.SQRT1_2
        ? '50-50'
        : Math.abs(lateral) < 0.3
          ? 'Boardslide'
          : lateral * side < 0
            ? 'Noseslide'
            : 'Tailslide'
    if (rail instanceof Cable)
      rail.kick(
        this.x,
        this.z,
        this.speed * Math.sin(this.yaw),
        -this.speed * Math.cos(this.yaw),
        true,
      )
    const drift = this.speed * Math.sin(this.yaw - p.yaw)
    this.railFrom = Math.sign(Math.abs(drift) > 0.2 ? -drift : lateral) || 1
    const turn = wrap(boardAngle)
    const planned = rail === this.railPick
    this.railPick = undefined
    this.deck = {
      angle: turn,
      offset: planned ? this.railMiss : lateral,
      assisted: planned,
      hop: this.railFlight,
      stance: planned ? this.committed?.stance : undefined,
    }
    this.committed = undefined
    this.newRail = true
    const switched = this.original && Math.cos(turn) < 0
    if (switched) this.fakie = !this.fakie
    this.landingTwist = 0
    this.rail = rail
    this.distance = distance
    this.sign = sign
    this.catchKind = hit.kind
    this.railAge = this.slideTime = this.touchdown = 0
    const yaw = boardAngle + (switched ? Math.PI : 0)
    this.railOffset = {
      x: this.x - p.x,
      y: this.y - p.y,
      z: this.z - p.z,
      yaw: Math.atan2(Math.sin(yaw), Math.cos(yaw)),
    }
    const entry = entrySpeed(
      this,
      p,
      this.riseSpeed,
      this.hop?.rail === rail ? this.hop : undefined,
    )
    // Flow keeps nearly all approach speed through a catch.
    this.speed = this.flow ? Math.max(entry, this.speed * 0.97) : entry
    this.x = p.x
    this.y = p.y
    this.z = p.z
    this.yaw = p.yaw
    this.pitch = p.pitch
    this.roll = 0
    this.hop = undefined
  }

  private catchRail(track: Course, ground: number) {
    const plan = this.approach
    this.highY = Math.max(this.highY, this.y)
    if (plan) plan.time -= step
    if (
      this.skipCatch ||
      (this.planted && !this.original) ||
      this.recentRail > 0.25 + 1e-9 ||
      (this.popped && this.air < 0.2)
    )
      return
    if (plan && plan.time <= 1e-9) {
      this.approach = undefined
      const p = atDistance(plan.rail, plan.distance, plan.sign)
      if (
        this.locked &&
        Math.hypot(p.x - this.x, p.z - this.z) <= 0.3 &&
        Math.abs(p.y - this.y) <= 0.25 &&
        visibleContact(track, this, p)
      ) {
        this.latch({ ...plan, kind: 'air' })
        return
      }
    }
    if (this.air < 0.1) return
    const hit = findContact(
      track,
      this,
      this.y <= ground ? 'touchdown' : 'air',
      this.ignoredRail,
      this.yaw + this.boardSpin,
      this.approach?.rail,
    )
    if (!hit || (this.original && this.dropsIn(track, hit))) return
    const p = atDistance(hit.rail, hit.distance, hit.sign)
    if (!plan && this.highY - Math.min(this.takeoffY, p.y) < 0.1) return
    // Keep an assisted line until the predicted crossing. A fallback
    // still catches an actual touchdown if terrain cuts that flight short.
    if (this.approach && !this.popped && this.y > ground) return
    this.latch(hit)
  }

  // Original: heading into the bowl passes over its coping, and so does
  // coming back down from an air off the wall.
  private dropsIn(track: Course, { rail, distance, sign, kind }: RailContact) {
    if (!('coping' in rail && rail.coping)) return false
    if (this.air && this.takeoff === 'vert' && this.vy < 0) return true
    const lip = atDistance(rail, distance, sign)
    if (kind !== 'coping' && Math.hypot(this.x - lip.x, this.z - lip.z) > 0.2) return true
    const into =
      this.speed * Math.sin(this.yaw - lip.yaw) * (this.lipOf(track, rail, lip)?.side ?? 0)
    return into > 0.5 && into > this.speed * 0.25
  }

  private groundCatch(track: Course, input: Controls) {
    // Original riders can roll onto a rail while crouched for the next jump.
    const busy = !this.original && (input.push < 0 || this.held)
    if (busy || this.buffered || this.recentRail > 0.25 || this.skipCatch) return false
    const meet = (kind: 'grace' | 'coping') => {
      const hit = findContact(track, this, kind, this.ignoredRail)
      return hit && !(this.original && this.dropsIn(track, hit)) ? hit : undefined
    }
    const found =
      (this.touchdown > 0 && meet('grace')) ||
      meet('coping') ||
      (!(this.original && (input.push < 0 || this.stepTime < stepOnEnd)) &&
        findContact(track, this, 'roll', this.ignoredRail))
    if (!found) return false
    this.latch(found)
    return true
  }

  tick(track: Course, input: Controls, land: Award) {
    this.wallCooldown = Math.max(0, this.wallCooldown - step)
    this.bumpCooldown = Math.max(0, this.bumpCooldown - step)
    if (this.wallTime > 0) {
      this.wallTime = Math.max(0, this.wallTime - step)
      if (this.wallTime < 1e-9) this.wallTime = 0
      return
    }
    this.support = undefined
    if (input.cruise) {
      const push = this.cruise.update(this.speed, input.push, !this.air && !this.rail)
      if (!input.manual && !input.noseManual && !input.crouch && push !== input.push)
        input = { ...input, push }
    } else if (this.cruise.target) this.cruise = new Cruise()
    this.input = clamp(input.turn, -1, 1)
    this.advance(track, input, land)
    if (!this.air || this.box) {
      this.boardSpin = this.spinRate = 0
      this.spinButton = this.squaring = false
    } else {
      const response = this.railFlight ? 30 : 10
      if (input.spin) this.spinButton = true
      // A dedicated spin commits immediately. Steering feathers the rotation.
      const maxRate = (420 * Math.PI) / 180
      if (!this.approach) this.committed = undefined
      if (this.original && this.committed && !this.board) {
        this.turnIntoCommit()
      } else if (this.original) {
        this.spinRate += (this.spinKey() - this.spinRate) * (1 - Math.exp(-step * response))
        this.turned += this.spinRate * step
        if (this.board) this.orient(track)
      } else if (this.spinButton) {
        this.spinRate = input.spin ? (input.turn < 0 ? -maxRate : maxRate) : 0
      } else {
        this.spinRate +=
          (clamp(input.turn, -1, 1) * maxRate - this.spinRate) * (1 - Math.exp(-step * response))
      }
      if (!this.board && !this.committed) this.boardSpin += this.spinRate * step
      if (this.squaring) {
        const off = this.boardSpin - Math.PI * Math.round(this.boardSpin / Math.PI)
        const most = 3 * Math.PI * step
        this.boardSpin -= clamp(off, -most, most)
        this.squaring = Math.abs(off) > most
      }
    }
    this.pose(track)
  }

  private steerWheels(steer: number) {
    this.gripTime = Math.min(0.3, this.gripTime + step)
    if (this.landingTwist)
      this.landingTwist *= clamp(1 - step / Math.max(step, 0.12 - this.gripTime + step))
    const grip = this.gripTime / 0.3
    return (
      grip *
      grip *
      (3 - 2 * grip) *
      this.lean *
      Math.abs(steer) *
      carveRate(this.speed, this.carve, this.crouch) *
      (this.standing ? 0.75 : 1) *
      step
    )
  }

  private advance(track: Course, input: Controls, land: Award) {
    let pitch = 0
    const turn = clamp(input.turn, -1, 1)
    const steer = Math.sign(turn) * Math.abs(turn) ** 1.5
    this.carve = Math.abs(steer) > 0.2 && this.lean * steer > 0 ? this.carve + step : 0
    // Let a committed counter-steer start carving the new way on this
    // tick. Keep the ordinary easing for releases and small stick noise.
    if (!this.air && !this.rail && !this.box && Math.abs(turn) > 0.6 && this.lean * steer < 0)
      this.lean = 0
    this.lean += (steer - this.lean) * (1 - Math.exp(-10 * step))
    this.boost = Math.max(0, this.boost - step)
    if (!this.rail) this.catchKind = null
    if (this.rail && !this.recentRail) {
      this.distance = nearestDistance(this.rail, this.x, this.z)
      this.sign = Math.cos(this.yaw - atDistance(this.rail, this.distance, 1).yaw) >= 0 ? 1 : -1
    }
    this.recentRail = this.rail ? 0.5 : Math.max(0, this.recentRail - step)
    this.buffered = Math.max(0, this.buffered - step)
    const pressed = !!input.crouch && !this.wasCrouch
    this.wasCrouch = !!input.crouch
    if (!this.rail) this.endTime = Infinity
    // Flow takes off on the press at full height. Letting go while still
    // rising trims the jump, so a quick tap gives the familiar low pop.
    if (this.flow && pressed && !this.chargeSpent && !this.box) {
      this.bufferedHold = chargeTime
      this.buffered = 0.3
      this.chargeSpent = true
      this.quick = !this.air
    }
    if (this.quick && this.air && !input.crouch) {
      this.quick = false
      if (this.vy > 0 && !this.rail) this.vy *= 0.79
    }
    if (input.jump && !this.chargeSpent) {
      this.bufferedHold = this.held
      this.buffered = 0.3
    }
    if (!input.crouch) this.chargeSpent = false
    this.held = input.crouch && !this.chargeSpent ? Math.min(chargeTime, this.held + step) : 0
    this.crouch = clamp(this.crouch + (input.crouch ? step / 0.3 : -step / 0.15))
    if (this.rail || this.air || this.box) this.pushes.advance(this.speed, input.push, step, true)
    if (this.box?.state === 'slide') {
      this.slideBox(track, input, turn, land)
      if (!this.air) return
    } else if (this.rail) {
      if (this.buffered) this.leaveRail(track, turn)
      else {
        // The brake does nothing on a rail in Original mode.
        this.slide(track, input.push < 0 && !this.original, turn, land)
        return
      }
    } else if (this.air) {
      this.guide(track, turn)
      if (this.grace > 1e-9 && this.buffered > 0) {
        if (this.board) this.fly(track, this.velocity(), this.board.up, true)
        else this.pop(track)
      }
      this.grace = Math.max(0, this.grace - step)
    } else {
      if (this.original) this.weight = track.light?.(this.x, this.z) ? 0.5 : 1
      if (this.wall) {
        this.climb(track, input, steer)
        return
      }
      if (this.original) this.trackStanding(track, input)
      if (this.groundCatch(track, input)) return
      this.touchdown = Math.max(0, this.touchdown - step)
      if (!this.touchdown) {
        this.skipCatch = false
        this.ignoredRail = null
      }
      this.yaw += this.steerWheels(steer)
      if (this.original && !this.standing) this.followSlope(track)
      if (this.flow) this.fallLine(track)
      pitch = this.ride(track, input)
    }

    const previous = this.y
    if (this.air && track.walls && this.meetWall(track)) return
    if (this.board) this.soar()
    else this.travel(track, pitch, input.push)
    if (!this.air && this.original) {
      this.rideBelt(track)
      if (track.walls && this.startClimb(track.walls)) return
      if (track.fans && this.catchWind(track)) return
    }
    if (this.wallTime > 0) {
      this.box = undefined
      return
    }
    const ground = floorAt(track, this.x, this.z, Math.max(previous, this.y) + 0.15)
    if (!this.air) {
      this.y = ground
      if (
        !this.original &&
        input.push >= 0 &&
        !this.skipCatch &&
        !this.recentRail &&
        this.speed > 3 &&
        !this.held &&
        Math.abs(turn) <= 0.6 &&
        this.assist?.strength !== 0 &&
        entryAhead(track, this.x, this.y, this.z, this.yaw) &&
        planRail(
          track,
          this,
          this.speed * Math.sin(this.yaw),
          6,
          -this.speed * Math.cos(this.yaw),
          this.ignoredRail,
          0,
          undefined,
          false,
          0,
          0,
          undefined,
          this.assist?.radius,
        )
      )
        this.launch(track, 6)
      return
    }

    this.air += step
    this.vy -= this.g * step
    if (track.fans) this.catchWind(track)
    if (this.board) this.level()
    this.catchRail(track, ground)
    if (this.rail || this.y <= ground) this.board = undefined
    if (this.rail || this.y <= ground) {
      if (
        this.box?.state === 'entry' &&
        !this.rail &&
        !this.planted &&
        track.slideBox &&
        onBox(track.slideBox, this.x, ground, this.z)
      ) {
        this.box.state = 'slide'
      } else this.box = undefined
      // Requests may wait in flight, but only the last 100 ms carry through contact.
      if (this.buffered < 0.2 - 1e-9) this.buffered = 0
      if (this.planted) land('Wallplant', 300)
      else if (
        this.spine &&
        track.spine &&
        Math.hypot(
          this.x - Math.sign(Math.sin(this.yaw)) * track.spine.radius,
          this.z - track.spine.z,
        ) <
          track.spine.radius - 0.5
      )
        land('Spine transfer', Math.round(this.air * 20) * 10)
      else if (this.move && this.air > 0.28 && this.speed > 1)
        land(this.move, Math.round(this.air * 20) * 10)
      if (!this.rail) {
        // A standing trick has no line of travel. The rider keeps the new
        // heading, and on a slope the fall carries them down it.
        if (this.original && this.speed < 0.3) {
          this.yaw += this.boardSpin
          this.boardSpin = 0
          if (contact(track, this.x, ground, this.z, this.yaw).pitch > 0.1) {
            this.yaw += Math.PI
            this.fakie = !this.fakie
          }
        }
        const landing = contact(track, this.x, ground, this.z, this.yaw)
        this.support = landing
        const impact = this.speed * Math.sin(landing.pitch) - this.vy * Math.cos(landing.pitch)
        this.compression = clamp(impact / 12)
        // Keep the forward component and convert downhill travel into speed.
        const tangent = this.speed * Math.cos(landing.pitch) + this.vy * Math.sin(landing.pitch)
        this.speed = Math.max(this.speed * 0.85, tangent)
        this.gripTime = 0
        if (this.original && Math.cos(this.boardSpin) < 0) this.fakie = !this.fakie
        this.sinceLanding = 0
        this.railPick = undefined
        // A half turn is a valid switch landing. Correct only the residual angle.
        const error = this.boardSpin - Math.PI * Math.round(this.boardSpin / Math.PI)
        if (this.speed > 1 && Math.abs(error) > Math.PI / 60) {
          this.landingTwist = error
          const penalty = (this.air >= 0.2 ? 0.15 : 0.3) * (this.flow ? 0.5 : 1)
          this.speed *= 1 - penalty * Math.sin(error) ** 2
        }
        this.y = ground
        this.touchdown = this.air >= 0.1 ? 0.3 : 0
        this.hop = undefined
      }
      this.spine = false
      this.approach = undefined
      this.locked = false
      if (this.rail) this.ignoredRail = null
      this.grace = this.air = this.vy = 0
      this.quick = false
      this.move = null
      this.launched = undefined
      this.airCurve = 0
      this.airPull = undefined
    }
  }

  private velocity(): Vec {
    return {
      x: this.speed * Math.sin(this.yaw),
      y: this.vy,
      z: -this.speed * Math.cos(this.yaw),
    }
  }
  // Split a velocity into the level motion and lift that flight runs on.
  private setVelocity({ x, y, z }: Vec) {
    this.speed = Math.hypot(x, z)
    if (this.speed > 1e-3) this.yaw = Math.atan2(x, -z)
    this.vy = y
  }

  // Original: climbing costs 30% less on gentle slopes and half on steep ones.
  // Steep walls give that half back on the way down.
  private credit(rise: number, pitch: number, roll = 0) {
    const level = Math.cos(pitch) * Math.cos(roll)
    if (level > 0.97) this.climbed = 0
    const steep = ease(15, 35, (Math.acos(clamp(level, -1, 1)) * 180) / Math.PI)
    if (rise > 0) {
      this.climbed += rise * 0.5 * steep
      return rise * (1 - 0.5 * steep - 0.3 * (1 - steep))
    }
    const paid = Math.min(this.climbed, -rise * 0.5 * steep)
    this.climbed -= paid
    return rise + paid
  }

  // Original: rolling over a shallow crest is mostly soaked up by the knees.
  private absorb(track: Course, lift: number, pitch: number) {
    if (!this.original || lift <= 0 || this.pad?.target || this.kickerAhead(track, pitch))
      return lift
    return lift * (1 - 0.85 * (1 - ease(20, 45, (pitch * 180) / Math.PI)))
  }

  // A low ramp with a drop behind it throws the rider straight up off its lip.
  private kickerAhead(track: Course, pitch: number) {
    if (!this.original || pitch < 0.25 || pitch > 0.96) return false
    let top = this.y
    for (let d = 0.3; d <= 4.5 + 1e-6; d += 0.3) {
      const h = floorAt(
        track,
        this.x + Math.sin(this.yaw) * d,
        this.z - Math.cos(this.yaw) * d,
        this.y + 2.5,
      )
      if (h > top) {
        if (h - top > 0.43) return false
        top = h
      } else if (top - h >= 0.3) {
        if (top > this.flatY + 1.6 || h < this.flatY - 0.6) return false
        if (h <= this.flatY + 0.8) return true
      }
    }
    return false
  }

  // Original: turn a jump by up to 10 degrees, or tip its arc a little, when
  // that finds a slope to land on or a smoother landing.
  private nudge(track: Course, popped: boolean) {
    if (this.approach || this.onPad || this.fan || this.box) return
    const target = this.ahead
    // Jumping at a wall is on purpose. It may be a wallplant.
    if (popped && target?.blocked) return
    // A jump that already comes down on a slide box stays on it.
    if (target && track.slideBox && onBox(track.slideBox, target.x, target.y, target.z)) return
    const own = target,
      flat = this.speed,
      pace = Math.hypot(flat, this.vy)
    if (pace < 1 || (!popped && own && own.time < 0.4 && own.y > this.y - 0.5)) return
    const level = this.yaw,
      rise = this.vy
    const tip = ((22 - 8 * ease(4, 12, pace)) * Math.PI) / 180
    const score = (hit: typeof own, speed: number, yaw: number, vy: number) => {
      if (!hit || hit.blocked) return -Infinity
      let n: Vec
      if (hit.on) n = hit.on.wall.normal(hit.on.s, hit.on.t)
      else {
        const { pitch, roll } = contact(track, hit.x, hit.y, hit.z, 0)
        n = unit({ x: -Math.tan(roll), y: 1, z: Math.tan(pitch) })
      }
      const v = { x: speed * Math.sin(yaw), y: vy - this.g * hit.time, z: -speed * Math.cos(yaw) }
      const into = -dot(v, n),
        size = Math.hypot(v.x, v.y, v.z)
      const smooth = Math.sqrt(Math.max(0, 1 - (into / Math.max(size, 1e-3)) ** 2))
      const slope = (Math.acos(clamp(n.y, -1, 1)) * 180) / Math.PI
      return (
        200 * smooth -
        20 * Math.max(0, into) +
        1000 * clamp(hit.time / 0.4) +
        (slope >= 15 && slope <= 60 ? 300 : 0)
      )
    }
    const base = score(own, flat, level, rise)
    const safe = base > -Infinity,
      ollie = popped && this.onFlat(track)
    let best = safe ? base + 150 : -Infinity,
      pick: { hit: typeof own; speed: number; yaw: number; vy: number } | undefined
    for (let i = 0; i < 6; i++) {
      const angle = ((90 + 60 * i) * Math.PI) / 180
      const yaw = level + (Math.sin(angle) * Math.PI) / 18
      const arc = Math.atan2(rise, flat) + Math.cos(angle) * tip
      const speed = pace * Math.cos(arc),
        vy = pace * Math.sin(arc)
      if (speed <= 0) continue
      if (safe && vy > rise + 0.05 && (rise < flat || ollie)) continue
      if (safe && vy < rise - 0.05 && ollie) continue
      const hit = predict(
        track,
        this.x,
        this.y,
        this.z,
        speed * Math.sin(yaw),
        vy,
        -speed * Math.cos(yaw),
        this.reach,
        this.g,
      )
      const value = score(hit, speed, yaw, vy)
      if (value > best) {
        best = value
        pick = { hit, speed, yaw, vy }
      }
    }
    if (!pick) return
    this.boardSpin -= wrap(pick.yaw - level)
    this.yaw = pick.yaw
    this.speed = pick.speed
    this.vy = pick.vy
    return (this.ahead = pick.hit)
  }
  private onFlat(track: Course) {
    const { pitch, roll } = contact(track, this.x, this.y, this.z, this.yaw)
    return Math.cos(pitch) * Math.cos(roll) >= 0.9
  }

  // Original: leaving an aimed pad sends the rider at its target. Full speed
  // gets all the way there and half speed only a quarter as fast.
  private throwAt() {
    const target = this.onPad ? this.pad?.target : undefined
    if (!target) return false
    const dx = target.x - this.x,
      dz = target.z - this.z,
      dy = target.y - this.y
    const far = Math.hypot(dx, dz),
      way = Math.atan2(dx, -dz)
    if (far < 0.01 || Math.cos(way - this.yaw) < 0.5) return false
    this.g = 11
    const angle = Math.min(
      (80 * Math.PI) / 180,
      Math.max(Math.atan2(this.vy, this.speed), Math.atan2(dy, far) + (8 * Math.PI) / 180),
    )
    const pace = Math.sqrt(
      (this.g * far * far) / (2 * Math.cos(angle) ** 2 * (far * Math.tan(angle) - dy)),
    )
    const power = clamp(this.padSpeed / 12) ** 2
    this.yaw = way
    this.speed = pace * Math.cos(angle) * power
    this.vy = pace * Math.sin(angle) * power
    this.launched = { tricks: power >= 0.5 }
    this.takeoff = 'pad'
    this.grace = 0
    return true
  }

  // Belts match the rider to their speed over half a second.
  private rideBelt(track: Course) {
    const belt = track.belts?.find((b) => {
      const x = this.x - b.x,
        z = this.z - b.z,
        s = Math.sin(b.yaw),
        c = Math.cos(b.yaw)
      return (
        this.y > b.low - 0.2 &&
        this.y < b.high + 0.2 &&
        Math.abs(x * c + z * s) < b.halfWidth &&
        Math.abs(x * s - z * c) < b.halfLength
      )
    })
    if (belt !== this.belt) this.leaveBelt()
    this.belt = belt
    if (!belt) return
    this.carried = Math.min(0.5, this.carried + step)
    const move = beltSpeed * 2 * this.carried * step
    this.displace(track, Math.sin(belt.yaw) * move, 0, -Math.cos(belt.yaw) * move)
    this.y = floorAt(track, this.x, this.z, this.y + 0.3)
  }
  private leaveBelt() {
    const { belt } = this
    this.belt = undefined
    if (!belt) return
    const add = beltSpeed * 2 * this.carried
    this.carried = 0
    const x = this.speed * Math.sin(this.yaw) + add * Math.sin(belt.yaw),
      z = -this.speed * Math.cos(this.yaw) - add * Math.cos(belt.yaw)
    this.speed = Math.hypot(x, z)
    if (this.speed < 0.1) return
    const yaw = Math.atan2(x, -z)
    if (Math.cos(yaw - this.yaw) < 0) this.fakie = !this.fakie
    this.yaw = yaw
  }

  // Fans blow 3.5 m up, strongest at the floor. Once one has the rider it
  // keeps hold until they are rising faster than its air.
  private blow(fan: Fan, x: number, y: number, z: number) {
    const h = y - fan.y
    if (h < -0.6 || h > 3.5) return 0
    const away = Math.hypot(x - fan.x, z - fan.z)
    return 120 * (1 - Math.max(0, h) / 3.5) * (1 - ease(fan.radius - 0.3, fan.radius, away))
  }
  private catchWind(track: Course) {
    this.inWind = false
    if (!this.air) {
      this.fan = undefined
      this.windArmed = true
    }
    if (this.rail || this.box || !track.fans) return false
    // A rolling rider is lifted just before the fan is under them.
    const ahead = this.air ? 0 : this.speed * 0.12 + (this.speed > 0.01 ? 0.5 : 0)
    const x = this.x + Math.sin(this.yaw) * ahead,
      z = this.z - Math.cos(this.yaw) * ahead
    let fan: Fan | undefined,
      wind = 0.5
    for (const f of track.fans) {
      const w = this.blow(f, x, this.y, z)
      if (w > wind) {
        wind = w
        fan = f
      }
    }
    if (this.fan) {
      const w = this.blow(this.fan, this.fan.x, this.y, this.fan.z)
      if (w < 0.5 || w <= this.vy) this.fan = undefined
      else if (w > wind) {
        wind = w
        fan = this.fan
      }
    }
    if (!fan) return false
    this.fan ??= fan
    if (this.windArmed) this.lifts++
    this.windArmed = false
    this.inWind = true
    if (!this.air) {
      this.launch(track, 1.5, true)
      this.grace = 0
      return true
    }
    this.approach = undefined
    this.predictionAge = Infinity
    if (wind > this.vy)
      this.vy += Math.min((wind - this.vy) * (1 - Math.exp(-3.2 * step)), 75 * step)
    return false
  }

  // Curved walls, ridden on their flattened sheet.
  private mount(on: Wall, s: number, t: number, up: number, across: number) {
    this.speed = Math.hypot(up, across)
    this.wall = { on, s, t, phi: Math.atan2(across, up) }
    this.air = this.vy = 0
    this.box = undefined
    this.support = undefined
    this.standing = false
    this.leaveBelt()
    this.place()
  }
  private place() {
    const { on, s, t, phi } = this.wall!
    Object.assign(this, on.point(s, t))
    this.yaw = on.yaw(t) + phi
    this.board = { up: on.normal(s, t), nose: on.heading(s, phi, t) }
    this.pitch = Math.asin(clamp(this.board.nose.y, -1, 1))
    this.roll = 0
  }
  private startClimb(walls: Wall[]) {
    if (this.rail || this.box) return false
    for (const wall of walls) {
      const { d, t, h } = wall.local(this)
      const off = this.yaw - wall.yaw(t)
      if (d <= 0 || d > 0.6 || h > 0.15 || !wall.covers(t) || Math.cos(off) < 0.02) continue
      this.mount(wall, d, t, this.speed * Math.cos(off), this.speed * Math.sin(off))
      return true
    }
    return false
  }

  private climb(track: Course, input: Controls, steer: number) {
    const w = this.wall!,
      { on } = w
    this.sinceLanding += step
    this.touchdown = Math.max(0, this.touchdown - step)
    if (!this.touchdown) {
      this.skipCatch = false
      this.ignoredRail = null
    }
    const slope = on.slope(w.s)
    w.phi += this.steerWheels(steer)
    w.phi += this.swing(w.phi, slope)
    this.yaw = on.yaw(w.t) + w.phi
    const up = Math.cos(w.phi)
    const pitch = Math.asin(clamp(Math.sin(slope) * up, -1, 1))
    this.propel(track, input, pitch, Math.cos(slope))
    const rise = this.speed * up * Math.sin(slope) * step
    this.speed = Math.sqrt(
      Math.max(0, this.speed ** 2 - 2 * slopeGravity * this.weight * this.credit(rise, slope)),
    )
    const bend = w.s < on.arc ? 1 / on.shape.radius : 0
    if (rise < 0)
      this.speed *=
        1 +
        0.55 *
          bend *
          this.speed *
          step *
          (1 - ease(7.5, 11.25, this.speed)) *
          (1 - Math.min(1, 2 * Math.abs(this.lean)))
    // Past vertical, only speed holds the rider on.
    // A rounded corner holds a rider who is riding along it too.
    const corner = on.bend / on.stretch(on.at(w.s).d)
    const held =
      slopeGravity * this.weight * Math.cos(slope) +
      (this.speed * up) ** 2 * bend +
      (this.speed * Math.sin(w.phi)) ** 2 * corner * Math.sin(slope)
    const leave = (popped: boolean) => {
      const heading = on.heading(w.s, w.phi, w.t)
      const v = { x: heading.x * this.speed, y: heading.y * this.speed, z: heading.z * this.speed }
      this.fly(track, v, on.normal(w.s, w.t), popped)
    }
    if (this.buffered || held < -1) {
      leave(!!this.buffered)
      return
    }
    w.s += this.speed * up * step
    w.t += (this.speed * Math.sin(w.phi) * step) / on.stretch(on.at(w.s).d)
    const rail = on.coping
    if (
      rail &&
      rail !== this.ignoredRail &&
      this.recentRail <= 0.25 &&
      on.reach - w.s < 0.3 &&
      this.speed * Math.abs(Math.sin(w.phi)) >= 4.5 &&
      Math.abs(Math.sin(w.phi)) >= Math.cos((35 * Math.PI) / 180) &&
      (-up <= 0.25 || -up * this.speed <= 0.5)
    ) {
      w.s = Math.min(w.s, on.reach)
      this.place()
      const distance = nearestDistance(rail, this.x, this.z)
      const sign = Math.cos(this.yaw - atDistance(rail, distance, 1).yaw) < 0 ? -1 : 1
      this.wall = this.board = undefined
      this.latch({ rail, distance, sign, kind: 'coping' })
      return
    }
    const onward = w.s <= on.reach ? carryOn(on, w.s, w.t) : undefined
    if (onward) {
      w.on = onward.wall
      w.t = onward.t
      this.place()
      return
    }
    if (w.s > on.reach || !on.covers(w.t)) {
      w.s = Math.min(w.s, on.reach)
      w.t = clamp(w.t, 0, on.shape.length)
      this.place()
      leave(false)
      return
    }
    if (w.s <= 0) {
      Object.assign(this, on.world(w.s, w.t, 0))
      this.y = floorAt(track, this.x, this.z, 0.3)
      this.wall = this.board = undefined
      return
    }
    this.place()
  }

  // Leave a wall. Near vertical the rider goes straight up and comes back to
  // it, less than 1.2 degrees off the face. Jumps push up more than out.
  private fly(track: Course, v: Vec, up: Vec, popped: boolean) {
    const from = this.wall?.on
    const out = unit({ x: -up.x, y: 0, z: -up.z })
    const steep = Math.acos(clamp(up.y, -1, 1))
    if (popped) {
      const n = ease(45, 90, (steep * 180) / Math.PI)
      const kick = popSpeed(this.bufferedHold, false)
      v = along(v, kick * (1 - 0.85 * n), up)
      if (v.y > 0) v.y += kick * 0.45 * n
      this.buffered = 0
    }
    // Past vertical, a rider who comes off falls away rather than going up.
    const hanging = up.y < -0.02
    let face = dot(v, out),
      vert = false
    const side = { x: v.x - out.x * face, z: v.z - out.z * face }
    if (!hanging && up.y < 0.2) {
      const pace = Math.hypot(face, v.y)
      if (v.y > 0.8 * pace) {
        const lean = (1.2 * Math.PI) / 180
        face = -Math.sin(lean) * pace
        v.y = Math.cos(lean) * pace
        vert = true
      }
    }
    vert ||= !hanging && up.y < 0.7 && v.y > 1.5
    if (vert) face = Math.min(0, face)
    this.setVelocity({ x: side.x + out.x * face, y: v.y, z: side.z + out.z * face })
    this.steered = this.assistSide = 0
    this.spineFrom = undefined
    if (!vert && !hanging) this.board = undefined
    const lift = vert || hanging || popped ? this.vy : this.absorb(track, this.vy, steep)
    this.launch(track, lift, !popped, popped)
    if (popped) this.pops++
    this.popped = popped
    if (!this.launched)
      this.takeoff = vert
        ? 'vert'
        : popped && up.y >= 0.9
          ? 'ollie'
          : popped && up.y >= 0.7
            ? 'ramp'
            : 'roll'
    if (from) this.spineOver = vert ? from.back && from : undefined
    this.wall = undefined
    if (this.spineOver) this.transfer(track)
    if (from && vert && this.takeoff === 'vert') this.bend(track, from)
  }

  // Straight up a spine, lean just far enough to come down on the other side.
  private spineOver?: Wall
  private transfer(track: Course) {
    const from = this.spineOver!
    const { back, lip } = from,
      spot = from.local(this).t,
      out = from.out(spot),
      side = from.side(spot)
    if (!back || (this.vy > 0 && this.y < lip.h - 0.02)) return
    this.spineOver = undefined
    if (this.vy <= 0 || this.approach) return
    const v = this.velocity(),
      across = dot(v, side),
      pace = Math.hypot(v.x * out.x + v.z * out.z, v.y)
    if (Math.atan2(Math.abs(across), pace) > Math.PI / 6) return
    for (let lean = 0.5; lean <= 20; lean += 0.5) {
      const a = (lean * Math.PI) / 180
      const way = along(
        along({ x: 0, y: pace * Math.cos(a), z: 0 }, pace * Math.sin(a), out),
        across,
        side,
      )
      const hit = predict(
        track,
        this.x,
        this.y,
        this.z,
        way.x,
        way.y,
        way.z,
        this.reach,
        this.g,
        false,
      )
      if (hit?.on?.wall !== back || lip.h - hit.y < 0.3) continue
      this.setVelocity(way)
      this.airCurve = 0
      this.airPull = undefined
      this.ahead = hit
      this.duration = this.air + hit.time
      this.landingIn = hit.time
      this.predictionAge = 0
      this.takeoff = 'spine'
      this.spineFrom = this.board!.up
      this.spineAt = this.air
      return
    }
  }

  private soar() {
    if (this.airCurve) this.yaw += this.airCurve * step
    if (this.airPull) {
      const v = this.velocity()
      this.setVelocity({ x: v.x + this.airPull.x * step, y: v.y, z: v.z + this.airPull.z * step })
    }
    const { x, y, z } = this.velocity()
    this.x += x * step
    this.y += (y - (this.g * step) / 2) * step
    this.z += z * step
  }
  // Rails and floors read the board as a level heading.
  private level() {
    const { nose, up } = this.board!
    const way = Math.hypot(nose.x, nose.z) > 0.2 ? nose : { x: -up.x, z: -up.z }
    this.boardSpin = wrap(Math.atan2(way.x, -way.z) - this.yaw)
  }

  // Spin, then turn and tilt the board to meet the landing.
  private orient(track: Course) {
    const board = this.board!
    if (this.spineOver) this.transfer(track)
    const spin = this.spinRate * step
    this.steered += spin
    turnBoard(board, spin)
    const left = Math.max(0, this.landingIn ?? this.duration - this.air)
    const on = this.ahead?.on
    const normal = on ? on.wall.normal(on.s, on.t) : { x: 0, y: 1, z: 0 }
    const landing = this.velocity()
    landing.y -= this.g * left
    const away = turnTo(board, unit(along(landing, -dot(landing, board.up), board.up)))
    const idle = Math.abs(this.input) <= 0.2
    if (
      on &&
      this.takeoff === 'vert' &&
      idle &&
      !this.spinLocked &&
      Math.abs(this.steered) < Math.PI / 6
    ) {
      // Come back down the wall facing the way out.
      const round = (a: number) => ((a % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)
      this.assistSide ||= Math.abs(away) > (3 * Math.PI) / 4 ? 1 : Math.sign(away) || 1
      let turn = round(away * this.assistSide)
      if (turn > (3 * Math.PI) / 2 - Math.PI / 4) {
        this.assistSide *= -1
        turn = 2 * Math.PI - turn
      }
      if (turn > 0.009) {
        const most = Math.min(
          turn * Math.min(1, step / Math.max(left - 0.15, 0.05)),
          2 * Math.PI * step,
        )
        turnBoard(board, this.assistSide * most)
        this.turned += this.assistSide * most
      }
    } else if (left <= 0.6 && (idle || this.spinLocked)) {
      const off = away - Math.PI * Math.round(away / Math.PI)
      if (Math.abs(off) < Math.PI / 3) {
        const most = ((150 * Math.PI) / 180) * step
        turnBoard(board, clamp((off * step) / Math.max(left - 0.06, step), -most, most))
      }
    }
    const limit = 2 * Math.PI * step
    const close = Math.max(left - 0.06, step)
    if (this.spineFrom) {
      // Roll over the top, from one face to the other.
      const total = this.air - this.spineAt + close
      const f = clamp((this.air - this.spineAt) / total)
      const axis = unit(cross(this.spineFrom, { x: 0, y: 1, z: 0 }))
      const whole = Math.acos(clamp(dot(this.spineFrom, normal), -1, 1))
      tiltToward(
        board,
        unit(rotate(this.spineFrom, axis, whole * f * f * (3 - 2 * f))),
        limit,
        axis,
      )
    } else {
      const gap = Math.acos(clamp(dot(board.up, normal), -1, 1))
      const turn =
        left <= 0.6
          ? (gap * step) / close
          : gap * (1 - Math.exp(-5 * step)) * clamp(this.air / (this.air + left) / 0.6)
      tiltToward(board, normal, Math.min(turn, limit))
    }
  }

  private meetWall(track: Course) {
    const v = this.velocity()
    const to = {
      x: this.x + v.x * step,
      y: this.y + (v.y - (this.g * step) / 2) * step,
      z: this.z + v.z * step,
    }
    const hit = wallHit(track.walls, this, to)
    if (!hit) return false
    v.y -= this.g * step * hit.fraction
    const { wall, s, t } = hit
    const up = wall.normal(s, t),
      climb = wall.heading(s, 0, t),
      side = wall.side(t)
    const rise = dot(v, climb),
      across = dot(v, side)
    const nose = this.board?.nose ?? {
      x: Math.sin(this.yaw + this.boardSpin) * Math.cos(this.pitch),
      y: Math.sin(this.pitch),
      z: -Math.cos(this.yaw + this.boardSpin) * Math.cos(this.pitch),
    }
    const facing = Math.atan2(dot(nose, side), dot(nose, climb))
    const flight = this.air
    this.compression = clamp(-dot(v, up) / 12)
    const turn = wrap(facing - Math.atan2(across, rise))
    if (Math.cos(turn) < 0) this.fakie = !this.fakie
    const error = turn - Math.PI * Math.round(turn / Math.PI)
    this.mount(wall, s, t, rise, across)
    if (this.speed > 1 && Math.abs(error) > Math.PI / 60) {
      this.landingTwist = error
      this.speed *= 1 - (flight >= 0.2 ? 0.15 : 0.3) * Math.sin(error) ** 2
    }
    if (this.buffered < 0.2 - 1e-9) this.buffered = 0
    this.boardSpin = this.gripTime = this.sinceLanding = this.grace = 0
    this.touchdown = flight >= 0.1 ? 0.3 : 0
    this.approach = this.railPick = this.hop = this.launched = this.spineOver = undefined
    this.airCurve = 0
    this.airPull = undefined
    this.spineFrom = undefined
    this.planted = this.locked = this.quick = false
    this.move = null
    return true
  }
}
