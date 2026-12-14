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
export { clamp }

export interface Rail {
  x: number
  start: number
  end: number
  y: number
}
export interface Course {
  height(x: number, z: number): number
  halfWidth: number
  halfLength: number
  rails: Rail[]
  boosts: { x: number; z: number }[]
}
export interface Controls {
  turn: number
  push: number
  // A one-step release pulse. Hosts without hold input can send a tap.
  jump: boolean
  crouch?: boolean
}
export type Move = 'Kickflip' | 'Pop shove-it' | '360 flip' | 'Backside 360' | 'Boardslide'
export const step = 1 / 120

type Award = (move: Move, value: number) => void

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
  private held = 0
  private buffered = 0
  private bufferedHold = 0
  private grace = 0
  private recentRail = 0
  private ignoredRail: Rail | null = null
  private slideTime = 0
  private sequence = 0
  private carve = 0
  private pushes = new PushCycle()

  constructor(track: Course, x: number, z: number) {
    this.x = x
    this.z = z
    this.y = track.height(x, z)
  }

  get charge() {
    return clamp(this.held / chargeTime)
  }

  cancelJump() {
    this.held = this.buffered = this.bufferedHold = 0
  }

  // Test the corrected path too. A rail beyond the first bank must not
  // pull the rider sideways through terrain. Rails currently run along Z.
  private forecast(track: Course) {
    const vx = this.speed * Math.sin(this.yaw)
    const vz = -this.speed * Math.cos(this.yaw)
    const height = (t: number) => this.y + (this.vy - 0.5 * gravity * t) * t
    const clearUntil = (dx: number, end: number) => {
      for (let t = 0.04; t < end; t += 0.04) {
        if (height(t) <= track.height(this.x + dx * t, this.z + vz * t)) return t
      }
      return end
    }
    let time = clearUntil(vx, 3)
    if (Math.abs(vz) <= 3 || Math.abs(vz) < 0.8 * this.speed) return time
    let correction = Infinity
    for (const rail of track.rails) {
      if (rail === this.ignoredRail) continue
      const disc = this.vy ** 2 + 2 * gravity * (this.y - rail.y)
      if (disc < -1e-9) continue
      const t = (this.vy + Math.sqrt(Math.max(0, disc))) / gravity
      if (t <= 0 || t > time) continue
      const z = this.z + vz * t
      const runout = vz < 0 ? z - rail.start : rail.end - z
      if (z < rail.start || z > rail.end || runout < 1.5) continue
      const miss = rail.x - (this.x + vx * t)
      const change = miss / t
      if (Math.abs(miss) > 1 || Math.abs(change) > 5) continue
      if (t === time && Math.abs(change) >= Math.abs(correction)) continue
      if (rail.y <= track.height(rail.x, z) || clearUntil(vx + change, t) < t) continue
      correction = change
      time = t
    }
    if (Number.isFinite(correction)) {
      this.yaw = Math.atan2(vx + correction, -vz)
      this.speed = Math.hypot(vx + correction, vz)
    }
    return time
  }

  private launch(track: Course, impulse: number, rollOff = false) {
    this.grace = rollOff ? 0.25 : 0
    this.vy = impulse
    // Mark takeoff before the first integration, without adding a phantom tick.
    this.air = Number.EPSILON
    this.duration = this.forecast(track)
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
  }

  private ride(track: Course, input: Controls) {
    const dx = Math.sin(this.yaw),
      dz = -Math.cos(this.yaw)
    const floor = track.height(this.x, this.z)
    const incline = (floor - track.height(this.x - 0.3 * dx, this.z - 0.3 * dz)) / 0.3
    const brake = input.push < 0
    this.speed = coast(this.speed, step, brake, this.crouch, clamp(this.boost / 1.5))
    this.speed = this.pushes.advance(this.speed, input.push, step, brake || !!input.crouch)
    if (
      track.boosts.some((p) => Math.abs(p.x - this.x) < 1.5 && Math.abs(p.z - this.z) < 1.6) &&
      this.speed > 0.3
    ) {
      if (this.speed < 20) this.speed = Math.min(20, this.speed + 60 * step)
      this.boost = 2.5
    }
    if (!brake && this.held >= 0.25 && Math.abs(incline) <= Math.sqrt(3))
      this.speed = tuck(this.speed, step)
    const crest =
      incline > 0.25 &&
      this.speed > 7 &&
      track.height(this.x + dx * 0.2, this.z + dz * 0.2) < floor + incline * 0.05
    if (this.buffered) this.pop(track, incline)
    else if (crest) this.launch(track, clamp(4 + incline * this.speed * 0.35, 5, 10), true)
  }

  private leaveRail(track: Course, turn: number) {
    const side = Math.abs(turn) > 0.3
    if (side) {
      this.ignoredRail = this.rail
      const along = this.speed * Math.cos(this.yaw)
      this.yaw = Math.atan2(Math.sign(turn * Math.cos(this.yaw)) * 3, along)
      this.speed = Math.hypot(3, along)
    }
    this.rail = null
    if (this.buffered) this.pop(track)
    else this.launch(track, side ? 3 : 0, !side)
  }

  tick(track: Course, input: Controls, land: Award) {
    const turn = clamp(input.turn, -1, 1)
    const steer = Math.sign(turn) * Math.abs(turn) ** 1.5
    this.carve = Math.abs(steer) > 0.2 && this.lean * steer > 0 ? this.carve + step : 0
    this.lean += (steer - this.lean) * (1 - Math.exp(-10 * step))
    this.boost = Math.max(0, this.boost - step)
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
      this.speed = Math.max(0, this.speed - (1.2 + (input.push < 0 ? 12 : 0)) * step)
      if (this.buffered || this.speed < 1 || Math.abs(turn) > 0.6) this.leaveRail(track, turn)
    } else if (this.air) {
      this.yaw += this.lean * 1.15 * step
      if (this.grace > 1e-9 && this.buffered > 0) this.pop(track)
      this.grace = Math.max(0, this.grace - step)
    } else {
      this.yaw +=
        this.lean * Math.abs(steer) * carveRate(this.speed, this.carve, this.crouch) * step
      this.ride(track, input)
    }

    const dx = Math.sin(this.yaw),
      dz = -Math.cos(this.yaw)
    this.x += dx * this.speed * step
    this.z += dz * this.speed * step
    const side = Math.abs(this.x) > track.halfWidth,
      end = Math.abs(this.z) > track.halfLength
    if (side || end) {
      this.x = clamp(this.x, -track.halfWidth, track.halfWidth)
      this.z = clamp(this.z, -track.halfLength, track.halfLength)
      this.yaw = Math.atan2(side ? -dx : dx, end ? dz : -dz)
      this.speed *= 0.88
    }
    if (this.rail) {
      this.slideTime += step
      if (this.slideTime >= 0.25) {
        land('Boardslide', 50)
        this.slideTime -= 0.25
      }
      if (this.z < this.rail.start || this.z > this.rail.end) {
        this.rail = null
        this.launch(track, 4, true)
      }
      return
    }

    const ground = track.height(this.x, this.z)
    if (!this.air) {
      if (this.y - ground > 0.15) {
        this.launch(track, 0, true)
        return
      }
      this.y = ground
      if (Math.abs(dz) > 0.94 && this.speed > 3 && !this.held) {
        const rail = track.rails.find(
          (r) =>
            Math.abs(this.x - r.x) < 0.45 && Math.abs(this.z - (dz < 0 ? r.end : r.start)) < 0.28,
        )
        if (rail) this.launch(track, 6)
      }
      return
    }

    // Include the apex when it falls between ticks, even for a tangent catch.
    const peak =
      this.vy > 0 && this.vy <= gravity * step ? this.y + this.vy ** 2 / (2 * gravity) : this.y
    this.air += step
    this.y += (this.vy - (gravity * step) / 2) * step
    this.vy -= gravity * step
    if (this.vy < 0 && Math.abs(dz) > 0.8 && this.speed > 3 && this.recentRail <= 0.25) {
      const rail = track.rails.find(
        (r) =>
          r !== this.ignoredRail &&
          this.z >= r.start &&
          this.z <= r.end &&
          Math.abs(this.x - r.x) < 0.6 &&
          peak + 1e-9 >= r.y &&
          this.y <= r.y &&
          ground < r.y,
      )
      if (rail) {
        this.x = rail.x
        this.yaw = dz < 0 ? 0 : Math.PI
        this.rail = rail
        this.slideTime = 0
      }
    }
    if (this.rail || this.y <= ground) {
      if (this.move && this.air > 0.28 && this.speed > 1)
        land(this.move, Math.round(this.air * 20) * 10)
      this.y = this.rail?.y ?? ground
      this.ignoredRail = null
      this.grace = this.air = this.vy = 0
      this.move = null
    }
  }
}
