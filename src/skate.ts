// Metres, seconds. A heading of zero travels down -Z. No render or input dependencies.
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
  jump: boolean
}
export type Move = 'Kickflip' | 'Pop shove-it' | '360 flip' | 'Backside 360' | 'Boardslide'
export const step = 1 / 120
export const clamp = (n: number, min = 0, max = 1) => Math.min(max, Math.max(min, n))

export class Rider {
  x = 0
  y = 0
  z = 0
  yaw = 0
  speed = 0
  vy = 0
  lean = 0
  air = 0
  duration = 0
  move: Move | null = null
  rail: Rail | null = null
  boost = 0
  buffer = 0
  slideTime = 0
  sequence = 0
  constructor(track: Course, x: number, z: number) {
    this.x = x
    this.z = z
    this.y = track.height(x, z)
  }
  // Predict the first crossing of the surface for the animation and rail assist.
  private launch(track: Course, impulse: number) {
    this.vy = impulse
    this.air = step
    const vx = this.speed * Math.sin(this.yaw),
      vz = -this.speed * Math.cos(this.yaw)
    let t = 0.05
    for (; t < 2; t += 0.025) {
      const x = this.x + t * vx,
        z = this.z + t * vz
      const y = this.y + impulse * t - 10 * t * t
      if (y <= track.height(x, z)) break
      if (impulse - 20 * t < 0 && Math.abs(vz) > 3) {
        const target = track.rails.find(
          (r) => z >= r.start && z <= r.end && Math.abs(x - r.x) < 1.2 && Math.abs(y - r.y) < 0.18,
        )
        if (target) {
          this.yaw = Math.atan2((target.x - this.x) / t, -vz)
          break
        }
      }
    }
    this.duration = t
    this.move =
      t >= 0.95
        ? '360 flip'
        : Math.abs(this.lean) > 0.3
          ? 'Backside 360'
          : this.sequence++ % 2
            ? 'Pop shove-it'
            : 'Kickflip'
  }
  tick(track: Course, input: Controls, land: (move: Move, value: number) => void) {
    if (input.jump) this.buffer = 0.13
    this.buffer = Math.max(0, this.buffer - step)
    this.boost = Math.max(0, this.boost - step)
    const turn = clamp(input.turn, -1, 1)
    this.lean += (turn - this.lean) * 0.09
    if (!this.rail) this.yaw += this.lean * (this.air ? 1.15 : 2.3) * step
    const accel = input.push > 0 ? 11 * input.push : input.push < 0 ? -21 : -2.1
    if (!this.air)
      this.speed = clamp(
        this.speed + step * accel,
        0,
        this.boost ? 16 : Math.max(13, this.speed - 6 * step),
      )
    if (this.rail && (this.buffer || this.speed < 1 || Math.abs(turn) > 0.6)) {
      this.rail = null
      this.launch(track, this.buffer ? 7 : 3)
      this.buffer = 0
    }
    const dx = Math.sin(this.yaw),
      dz = -Math.cos(this.yaw)
    const floor = track.height(this.x, this.z)
    const incline = (floor - track.height(this.x - 0.3 * dx, this.z - 0.3 * dz)) / 0.3
    if (!this.air && !this.rail) {
      if (track.boosts.some((p) => Math.abs(p.x - this.x) < 1.5 && Math.abs(p.z - this.z) < 1.6)) {
        this.speed = 16
        this.boost = 0.9
      }
      const crest =
        incline > 0.25 &&
        this.speed > 7 &&
        track.height(this.x + dx * 0.2, this.z + dz * 0.2) < floor + incline * 0.05
      if (this.buffer || crest) {
        this.launch(track, clamp((this.buffer ? 7 : 4) + incline * this.speed * 0.35, 5, 10))
        this.buffer = 0
      }
    }
    this.x += dx * this.speed * step
    this.z += dz * this.speed * step
    // Carve back into the park at the edge of a quarter pipe.
    if (Math.abs(this.x) > track.halfWidth || Math.abs(this.z) > track.halfLength) {
      const side = Math.abs(this.x) > track.halfWidth,
        end = Math.abs(this.z) > track.halfLength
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
        this.launch(track, 4)
      }
      return
    }
    const ground = track.height(this.x, this.z)
    if (!this.air) {
      this.y = ground
      // Roll up onto the end of a rail if already lined up. A jump still
      // lets the player lock on anywhere along it with a wider tolerance.
      if (Math.abs(dz) > 0.94 && this.speed > 3) {
        const rail = track.rails.find(
          (r) =>
            Math.abs(this.x - r.x) < 0.45 && Math.abs(this.z - (dz < 0 ? r.end : r.start)) < 0.28,
        )
        if (rail) this.launch(track, 6)
      }
      return
    }
    this.air += step
    this.vy -= 20 * step
    const old = this.y
    this.y += this.vy * step
    if (this.vy < 0 && Math.abs(dz) > 0.8 && this.speed > 3) {
      const rail = track.rails.find(
        (r) =>
          this.z >= r.start &&
          this.z <= r.end &&
          Math.abs(this.x - r.x) < 0.72 &&
          old >= r.y &&
          this.y <= r.y,
      )
      if (rail) {
        this.x = rail.x
        this.y = rail.y
        this.yaw = dz < 0 ? 0 : Math.PI
        this.rail = rail
        this.slideTime = 0
      }
    }
    if (this.rail || this.y <= ground) {
      if (this.move && this.air > 0.28 && this.speed > 1)
        land(this.move, Math.round(this.air * 20) * 10)
      this.y = this.rail?.y ?? ground
      this.air = this.vy = 0
      this.move = null
    }
  }
}
