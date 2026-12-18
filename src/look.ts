// Free look, as in the reference: while the rider stands still on the ground
// a mouse drag, the wheel or the right stick orbits the camera round them.
// Riding off, or leaving the ground, swings it back behind over 0.9 s.
const degreesPerPixel = 0.3,
  lowest = -10,
  highest = 80,
  nearest = 1.5,
  farthest = 6,
  smooth = 0.07,
  back = 0.9,
  // Full right stick turns 600 pixels' worth a second.
  stickPixels = 600,
  deadZone = 0.15

export const stickLook = (value: number) => {
  const size = Math.abs(value)
  if (size <= deadZone) return 0
  const f = (size - deadZone) / (1 - deadZone)
  return Math.sign(value) * f * f
}
export function stickPixelsFor(axis: number, dt: number) {
  return stickLook(axis) * stickPixels * Math.min(0.1, dt)
}

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v))
const wrap = (d: number) => ((((d + 180) % 360) + 360) % 360) - 180
const ease = (v: number) => {
  const t = clamp(v, 0, 1)
  return t * t * (3 - 2 * t)
}

// Angles in degrees. Yaw 0 puts the camera south of the pivot (+Z), the way
// the chase camera sits behind a rider heading north.
export interface Orbit {
  yaw: number
  pitch: number
  radius: number
}
export function orbitOf(dx: number, dy: number, dz: number): Orbit {
  const radius = Math.hypot(dx, dy, dz) || 1
  return {
    yaw: (Math.atan2(dx, dz) * 180) / Math.PI,
    pitch: (Math.atan2(dy, Math.hypot(dx, dz)) * 180) / Math.PI,
    radius,
  }
}
export function offsetOf({ yaw, pitch, radius }: Orbit) {
  const y = (yaw * Math.PI) / 180,
    p = (pitch * Math.PI) / 180
  return {
    x: Math.sin(y) * Math.cos(p) * radius,
    y: Math.sin(p) * radius,
    z: Math.cos(y) * Math.cos(p) * radius,
  }
}

export class FreeLook {
  // How much of the free view is shown, before easing.
  weight = 0
  active = false
  private returning = false
  private want: Orbit = { yaw: 0, pitch: 0, radius: 3 }
  private now: Orbit = { yaw: 0, pitch: 0, radius: 3 }
  private swing = NaN
  private dx = 0
  private dy = 0
  private wheel = 0
  drag(dx: number, dy: number) {
    this.dx += dx
    this.dy += dy
  }
  zoom(delta: number) {
    this.wheel += delta
  }
  reset() {
    this.active = this.returning = false
    this.weight = this.dx = this.dy = this.wheel = 0
    this.swing = NaN
  }
  // The chase camera's own orbit goes in. What comes out is the orbit to
  // place the camera on, and how far to look at the rider instead of ahead.
  update(dt: number, chase: Orbit, grounded: boolean, speed: number) {
    const moved = this.dx !== 0 || this.dy !== 0 || this.wheel !== 0
    if (grounded && speed < 0.5 && moved) {
      if (!this.active || this.weight < 1) {
        const from = this.active ? this.now : chase
        this.now = { ...from, radius: clamp(from.radius, nearest, farthest) }
        this.now.pitch = clamp(this.now.pitch, lowest, highest)
        this.want = { ...this.now }
        this.swing = NaN
      }
      this.active = true
      this.returning = false
      this.weight = 1
      this.want.yaw += this.dx * degreesPerPixel
      this.want.pitch = clamp(this.want.pitch + this.dy * degreesPerPixel, lowest, highest)
      if (this.wheel)
        this.want.radius = clamp(this.want.radius * Math.exp(this.wheel * 0.001), nearest, farthest)
    }
    this.dx = this.dy = this.wheel = 0
    if (!this.active) return { orbit: chase, focus: 0 }
    const k = 1 - Math.exp(-dt / smooth)
    this.now.yaw += (this.want.yaw - this.now.yaw) * k
    this.now.pitch += (this.want.pitch - this.now.pitch) * k
    this.now.radius += (this.want.radius - this.now.radius) * k
    if (!grounded || speed > 1) this.returning = true
    if (this.returning) this.weight = Math.max(0, this.weight - dt / back)
    const u = ease(this.weight)
    let orbit = this.now
    if (u < 1) {
      // Swing back the short way round.
      if (Number.isNaN(this.swing)) this.swing = wrap(this.now.yaw - chase.yaw)
      orbit = {
        yaw: chase.yaw + this.swing * u,
        pitch: chase.pitch + (this.now.pitch - chase.pitch) * u,
        radius: chase.radius + (this.now.radius - chase.radius) * u,
      }
    }
    if (this.weight <= 0) this.reset()
    return { orbit, focus: u }
  }
}
