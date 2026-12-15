import { contact, floorAt, predict, rollSpeed, slopeGravity, type Surfaces } from './terrain.ts'
// Metres, seconds. A heading of zero travels down -Z. No render or input dependencies.
import {
  PushCycle,
  carveRate,
  chargeTime,
  clamp,
  coast,
  gravity,
  popSpeed,
  tuck,
} from './motion.ts'
import {
  atDistance,
  entryAhead,
  nearestDistance,
  pathOf,
  planRail,
  type Rail,
  type Approach,
} from './rails.ts'
export { clamp, type Rail }
export interface Course {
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
}
export type Move = 'Kickflip' | 'Pop shove-it' | '360 flip' | 'Backside 360' | 'Boardslide'
export const step = 1 / 120

type Award = (move: Move | 'Wallplant' | 'Spine transfer', value: number) => void

export class Rider {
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
  private held = 0
  private buffered = 0
  private bufferedHold = 0
  private grace = 0
  private recentRail = 0
  private ignoredRail: Rail | null = null
  private approach?: Approach
  private locked = false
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

  constructor(track: Course, x: number, z: number, spawnHeight = track.height(x, z)) {
    this.x = x
    this.z = z
    this.y = floorAt(track, x, z, spawnHeight + 0.15)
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

  cancelJump() {
    this.held = this.buffered = this.bufferedHold = 0
  }

  private aim(track: Course, target?: Rail) {
    const vx = this.speed * Math.sin(this.yaw),
      vz = -this.speed * Math.cos(this.yaw)
    this.approach = planRail(
      track,
      this,
      vx,
      this.vy,
      vz,
      this.ignoredRail,
      this.recentRail - 0.25,
      target,
    )
    const plan = this.approach
    if (plan) {
      this.yaw = Math.atan2(plan.vx, -plan.vz)
      this.speed = Math.hypot(plan.vx, plan.vz)
    }
    return plan?.time ?? predict(track, this.x, this.y, this.z, vx, this.vy, vz)?.time ?? 3
  }

  // The initial correction leaves steering live. Recheck the chosen path just
  // before contact, including the capsule sweep, then hold that heading.
  private guide(track: Course, turn: number) {
    if (this.approach && Math.abs(turn) > 0.6) {
      this.approach = undefined
      this.predictionAge = Infinity
    }
    if (!this.approach) this.locked = false
    if (!this.locked) this.yaw += this.lean * 1.15 * step
    if (this.approach && !this.locked && this.approach.time <= 0.25) {
      this.duration = this.air + this.aim(track, this.approach.rail)
      this.locked = !!this.approach
      this.predictionAge = Infinity
    }
  }

  private launch(track: Course, impulse: number, rollOff = false) {
    this.grace = rollOff ? 0.25 : 0
    this.vy = impulse
    // Mark takeoff before the first integration, without adding a phantom tick.
    this.air = Number.EPSILON
    this.predictionAge = Infinity
    this.popped = this.planted = this.spine = false
    this.locked = false
    this.duration = this.aim(track)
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
  }

  private pop(track: Course, incline = 0) {
    const impulse = popSpeed(this.bufferedHold, this.recentRail > 0)
    this.buffered = 0
    this.launch(track, impulse + Math.max(0, incline) * this.speed * 0.35)
    this.popped = true
  }

  private ride(track: Course, input: Controls) {
    const dx = Math.sin(this.yaw),
      dz = -Math.cos(this.yaw)
    const { pitch } = contact(track, this.x, this.y, this.z, this.yaw)
    const incline = Math.tan(pitch)
    const brake = input.push < 0
    this.speed = coast(this.speed, step, brake, this.crouch, clamp(this.boost / 1.5))
    this.speed = this.pushes.advance(this.speed, input.push, step, brake || !!input.crouch)
    this.onPad =
      track.boosts.some((p) => Math.abs(p.x - this.x) < 1.5 && Math.abs(p.z - this.z) < 1.6) &&
      this.speed > 0.3 &&
      this.y - track.height(this.x, this.z) < 0.15
    if (this.onPad) this.boost = 2.5
    if (!brake && this.held >= 0.25 && Math.abs(incline) <= Math.sqrt(3))
      this.speed = tuck(this.speed, step)
    if (this.buffered) this.pop(track, incline)
    else if (pitch > 0.1 && this.speed > 6.5) {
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
      }
    }
    return pitch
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
          if (
            this.air &&
            this.popped &&
            !this.planted &&
            Math.abs(hit.ny) < 0.2 &&
            this.speed >= 2 &&
            -into >= this.speed * 0.4 &&
            this.y > floorAt(track, this.x, this.z, this.y) + 0.15
          ) {
            this.planted = true
            this.wallTime = 0.15
            this.speed *= 0.8
            this.yaw = Math.atan2(vx - 2 * into * nx, -vz + 2 * into * nz)
            this.vy = Math.max(0, this.vy)
            this.move = null
          } else {
            this.speed = Math.hypot(vx - into * nx, vz - into * nz)
            if (this.speed > 0.01) this.yaw = Math.atan2(vx - into * nx, -vz + into * nz)
          }
        }
        if (this.rail) {
          this.rail = null
          this.launch(track, 0, true)
        }
      }
      this.predictionAge = Infinity
    }
    this.x += dx * fraction
    this.z += dz * fraction
    this.y += dy * fraction
    return !hit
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
      if (this.onPad && this.speed < 20) this.speed = Math.min(20, this.speed + 60 * step)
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

  private leaveRail(track: Course, turn: number) {
    const side = Math.abs(turn) > 0.3
    if (side) {
      this.ignoredRail = this.rail
      this.yaw += Math.atan2(Math.sign(turn) * 3, this.speed)
      this.speed = Math.hypot(3, this.speed)
    }
    this.rail = null
    if (this.buffered) this.pop(track)
    else this.launch(track, side ? 3 : 0, !side)
  }

  private slide(track: Course, brake: boolean, land: Award) {
    const rail = this.rail!
    const path = pathOf(rail)
    let pose = atDistance(rail, this.distance, this.sign)
    const grade = slopeGravity * Math.sin(pose.pitch)
    const drag = this.grinding ? 0.25 : 1.2
    this.speed = Math.max(0, this.speed - (drag + grade + (brake ? 12 : 0)) * step)
    if (this.speed < 1) {
      if (grade > drag && !brake) this.sign *= -1
      else if (grade >= -drag || brake) {
        this.leaveRail(track, 0)
        return
      }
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
      this.roll = 0
      if (!this.displace(track, next.x - this.x, next.y - this.y, next.z - this.z)) return
      travel -= delta
    }
    this.slideTime += step
    if (this.slideTime >= 0.25) {
      land('Boardslide', 50)
      this.slideTime -= 0.25
    }
    if (this.sign > 0 ? this.distance >= path.length - 1e-8 : this.distance <= 1e-8) {
      this.ignoredRail = rail
      this.rail = null
      this.launch(track, 4, true)
    }
  }

  private catchRail(track: Course) {
    const plan = this.approach
    if (!plan) return
    plan.time -= step
    if (plan.time > 1e-9) return
    this.approach = undefined
    const { rail, distance, sign } = plan
    const p = atDistance(rail, distance, sign)
    if (
      !this.locked ||
      Math.hypot(p.x - this.x, p.z - this.z) > 0.3 ||
      Math.abs(p.y - this.y) > 0.25 ||
      p.y <= floorAt(track, p.x, p.z, p.y + 0.15) ||
      track.surfaces?.sweep(this.x, this.y, this.z, p.x - this.x, p.y - this.y, p.z - this.z)
    )
      return
    this.rail = rail
    this.distance = distance
    this.sign = sign
    this.slideTime = 0
    this.speed *= (1 + Math.abs(Math.cos(this.yaw - p.yaw))) / 2
    this.x = p.x
    this.y = p.y
    this.z = p.z
    this.yaw = p.yaw
    this.pitch = p.pitch
    this.roll = 0
  }

  tick(track: Course, input: Controls, land: Award) {
    if (this.wallTime > 0) {
      this.wallTime = Math.max(0, this.wallTime - step)
      if (this.wallTime < 1e-9) this.wallTime = 0
      return
    }
    this.support = undefined
    this.advance(track, input, land)
    this.pose(track)
  }

  private advance(track: Course, input: Controls, land: Award) {
    let pitch = 0
    const turn = clamp(input.turn, -1, 1)
    const steer = Math.sign(turn) * Math.abs(turn) ** 1.5
    this.carve = Math.abs(steer) > 0.2 && this.lean * steer > 0 ? this.carve + step : 0
    this.lean += (steer - this.lean) * (1 - Math.exp(-10 * step))
    this.boost = Math.max(0, this.boost - step)
    if (this.rail && !this.recentRail) {
      this.distance = nearestDistance(this.rail, this.x, this.z)
      this.sign = Math.cos(this.yaw - atDistance(this.rail, this.distance, 1).yaw) >= 0 ? 1 : -1
    }
    this.recentRail = this.rail ? 0.5 : Math.max(0, this.recentRail - step)
    this.buffered = Math.max(0, this.buffered - step)
    if (input.jump) {
      this.bufferedHold = this.held
      this.buffered = 0.1
    }
    this.held = input.crouch ? Math.min(chargeTime, this.held + step) : 0
    this.crouch = clamp(this.crouch + (input.crouch ? step / 0.3 : -step / 0.15))
    if (this.rail || this.air) this.pushes.advance(this.speed, input.push, step, true)
    if (this.rail) {
      if (this.buffered || Math.abs(turn) > 0.6) this.leaveRail(track, turn)
      else {
        this.slide(track, input.push < 0, land)
        return
      }
    } else if (this.air) {
      this.guide(track, turn)
      if (this.grace > 1e-9 && this.buffered > 0) this.pop(track)
      this.grace = Math.max(0, this.grace - step)
    } else {
      this.yaw +=
        this.lean * Math.abs(steer) * carveRate(this.speed, this.carve, this.crouch) * step
      pitch = this.ride(track, input)
    }

    const previous = this.y
    this.travel(track, pitch, input.push)
    if (this.wallTime > 0) return
    const ground = floorAt(track, this.x, this.z, Math.max(previous, this.y) + 0.15)
    if (!this.air) {
      this.y = ground
      if (
        this.speed > 3 &&
        !this.held &&
        Math.abs(turn) <= 0.6 &&
        entryAhead(track, this.x, this.y, this.z, this.yaw)
      )
        this.launch(track, 6)
      return
    }

    this.air += step
    this.vy -= gravity * step
    this.catchRail(track)
    if (this.rail || this.y <= ground) {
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
        const landing = contact(track, this.x, ground, this.z, this.yaw)
        this.support = landing
        const impact = this.speed * Math.sin(landing.pitch) - this.vy * Math.cos(landing.pitch)
        this.compression = clamp(impact / 12)
        // Keep the forward component and convert downhill travel into speed.
        const tangent = this.speed * Math.cos(landing.pitch) + this.vy * Math.sin(landing.pitch)
        this.speed = Math.max(this.speed * 0.85, tangent)
        this.y = ground
      }
      this.spine = false
      this.approach = undefined
      this.locked = false
      this.ignoredRail = null
      this.grace = this.air = this.vy = 0
      this.move = null
    }
  }
}
