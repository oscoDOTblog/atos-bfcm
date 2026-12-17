import { BoxSlide, onBox, type SlideBox, type BoxMove } from './box-slide.ts'
import { contact, floorAt, predict, rollSpeed, slopeGravity, type Surfaces } from './terrain.ts'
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
export { clamp, type Rail }
export interface Course {
  slideBox?: SlideBox
  surfaces?: Surfaces
  height(x: number, z: number): number
  halfWidth: number
  halfLength: number
  minZ?: number
  spine?: { z: number; radius: number }
  rails: Rail[]
  boosts: { x: number; z: number }[]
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
export type Takeoff = 'roll' | 'ollie' | 'ramp' | 'vert' | 'spine' | 'rail' | 'drive'
// How the deck met a rail. Angles and offsets are relative to rail travel.
export type DeckContact = { angle: number; offset: number; assisted: boolean; hop: boolean }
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
    return plan ?? predict(track, this.x, this.y, this.z, vx, this.vy, vz)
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
    const forecast = this.aim(track, undefined, lift)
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
    const boost = surface && this.onPad ? 4.5 : 0
    const lift =
      boost +
      (this.air ? this.vy : speed * Math.sin(pitch)) +
      impulse * (surface ? Math.cos(pitch) : 1)
    this.speed = Math.max(0, speed * Math.cos(pitch) - (surface ? impulse * Math.sin(pitch) : 0))
    this.buffered = 0
    const landing = this.launch(track, scale < 1 ? Math.max(impulse, lift) : lift, false, true)
    const up = surface ? Math.cos(surface.pitch) * Math.cos(surface.roll) : 1
    if (!this.railFlight)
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

  private ride(track: Course, input: Controls) {
    const dx = Math.sin(this.yaw),
      dz = -Math.cos(this.yaw)
    const { pitch, roll } = contact(track, this.x, this.y, this.z, this.yaw)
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
        (this.original &&
          (this.balancing > 0 ||
            this.sinceLanding < 0.25 ||
            Math.cos(pitch) * Math.cos(roll) < 0.7)),
      target || 15,
    )
    if (this.balancing) this.speed *= Math.exp(-0.075 * clamp(this.balancing / 0.6) * step)
    this.onPad =
      track.boosts.some((p) => Math.abs(p.x - this.x) < 1.5 && Math.abs(p.z - this.z) < 1.6) &&
      (this.original || dz <= -Math.SQRT1_2) &&
      this.speed > 0.3 &&
      this.y - track.height(this.x, this.z) < 0.15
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
        const lift = this.speed * Math.sin(incoming)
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
      if (!this.rail) {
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
      const hit = predict(
        track,
        this.x,
        this.y,
        this.z,
        this.speed * Math.sin(this.yaw),
        this.vy,
        -this.speed * Math.cos(this.yaw),
      )
      this.landingIn = hit && !hit.blocked ? hit.time : null
      if (hit && !hit.blocked) {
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
    const vertical = this.air ? (this.vy - (gravity * step) / 2) * step : 0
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
        this.launch(track, this.speed * Math.sin(pitch), true)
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
        rise * (1 - assist),
        pitch,
        next.pitch,
        push < 0 ? 1 : this.lean,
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
    const toward = (target: number, rate: number) => {
      const limit = ((rate * Math.PI) / 180) * step
      this.yaw += clamp(wrap(target - this.yaw), -limit, limit)
    }
    const uphill = Math.atan2(gx, -gz)
    const climb = Math.cos(this.yaw - uphill)
    // Nobody rests on a slope too steep to stand on.
    if (climb * grade < (slope > 30 ? 0.12 : -0.05)) this.speed = Math.max(this.speed, 0.3)
    if (this.speed < 0.3 && climb * grade > 0.12) {
      this.yaw += Math.PI
      this.speed = 0.3
      this.fakie = !this.fakie
      this.reverts++
      return
    }
    toward(
      climb > 0 ? uphill : uphill + Math.PI,
      90 * ease(15, 45, slope) * (1 - ease(0, 6, this.speed)) * (1 - clamp(Math.abs(this.lean))),
    )
    const across = Math.sin(this.yaw - uphill)
    if (climb > 0 && Math.abs(across) > 0.02)
      toward(
        uphill + (Math.sign(across) * Math.PI) / 2,
        150 * ease(30, 60, slope) * (1 - ease(0, 4, this.speed)) * clamp(2.5 * Math.abs(across)),
      )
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
  private followRim(track: Course, turn: number, brake: boolean) {
    const pivot = atDistance(this.rail!, this.distance, this.sign)
    const face = lipFace(track, pivot)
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
        ? lipFace(track, atDistance(rail, this.distance, this.sign))?.side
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
      ? lipFace(track, { x: this.x, y: this.y, z: this.z, yaw: this.yaw })?.side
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
    const grade = railGravity * Math.sin(pose.pitch)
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
    if (this.speed < 0.25 && grade > railGravity * 0.05 && !brake) {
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
      !(this.original && coping && lipFace(track, pose)) &&
      (brake || (grade <= railGravity * 0.05 && grade >= -drag)) &&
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
    }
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
    const into = this.speed * Math.sin(this.yaw - lip.yaw) * (lipFace(track, lip)?.side ?? 0)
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
      if (this.original) {
        this.spinRate += (this.spinKey() - this.spinRate) * (1 - Math.exp(-step * response))
        this.turned += this.spinRate * step
      } else if (this.spinButton) {
        this.spinRate = input.spin ? (input.turn < 0 ? -maxRate : maxRate) : 0
      } else {
        this.spinRate +=
          (clamp(input.turn, -1, 1) * maxRate - this.spinRate) * (1 - Math.exp(-step * response))
      }
      this.boardSpin += this.spinRate * step
      if (this.squaring) {
        const off = this.boardSpin - Math.PI * Math.round(this.boardSpin / Math.PI)
        const most = 3 * Math.PI * step
        this.boardSpin -= clamp(off, -most, most)
        this.squaring = Math.abs(off) > most
      }
    }
    this.pose(track)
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
      if (this.grace > 1e-9 && this.buffered > 0) this.pop(track)
      this.grace = Math.max(0, this.grace - step)
    } else {
      if (this.original) this.trackStanding(track, input)
      if (this.groundCatch(track, input)) return
      this.touchdown = Math.max(0, this.touchdown - step)
      if (!this.touchdown) {
        this.skipCatch = false
        this.ignoredRail = null
      }
      this.gripTime = Math.min(0.3, this.gripTime + step)
      if (this.landingTwist)
        this.landingTwist *= clamp(1 - step / Math.max(step, 0.12 - this.gripTime + step))
      const grip = this.gripTime / 0.3
      this.yaw +=
        grip *
        grip *
        (3 - 2 * grip) *
        this.lean *
        Math.abs(steer) *
        carveRate(this.speed, this.carve, this.crouch) *
        (this.standing ? 0.75 : 1) *
        step
      if (this.original && !this.standing) this.followSlope(track)
      if (this.flow) this.fallLine(track)
      pitch = this.ride(track, input)
    }

    const previous = this.y
    this.travel(track, pitch, input.push)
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
    this.vy -= gravity * step
    this.catchRail(track, ground)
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
    }
  }
}
