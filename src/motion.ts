// Engine-free scalar model. Metres, seconds, radians. See docs/BFCM-tuning.json
// for reference measurements and tests/motion.test.mjs for comparisons.
export const clamp = (n: number, min = 0, max = 1) => Math.min(max, Math.max(min, n))
export const gravity = 21.582
export const chargeTime = 0.5
export const speedLimit = 22
const smooth = (x: number) => clamp(x) ** 2 * (3 - 2 * clamp(x))

export function popSpeed(held: number, rail: boolean) {
  return Math.sqrt(2 * gravity * 0.8) * (1 + clamp(held / chargeTime) * (rail ? 0.35 : 0.26))
}

export function carveRate(speed: number, held: number, crouch: number) {
  const v = Math.max(3, speed)
  return Math.min(v / 1.4, 13 / v) * (1 + 0.5 * smooth(held)) * (1 + 0.25 * crouch)
}

export function coast(speed: number, dt: number, brake: boolean, crouch: number, carry: number) {
  const excess = Math.max(0, speed - 12) * 0.5 * (1 - 0.35 * crouch) * (1 - carry)
  const drag = 0.42 + 0.3 * clamp(4 - speed) + excess + (brake ? 12 : 0)
  const next = Math.max(0, speed - drag * dt)
  return next > speedLimit ? Math.max(speedLimit, next - 20 * dt) : next
}

export function tuck(speed: number, dt: number) {
  if (speed < 0.5 || speed >= 15.5) return speed
  const taper = clamp((15.5 - speed) / (15.5 * 0.25))
  return Math.min(15.5, speed + 6 * taper * dt)
}

// A tap queues one complete kick. Holding repeats at a gentler pace.
// Start the first kick at foot contact so a stationary rider responds immediately.
const contact = 0.2833
const duration = 0.575
const progress = (time: number) => smooth((time - contact) / (duration - contact))
export class PushCycle {
  private age = Infinity
  private down = false
  private queued = 0
  private gain = 0
  private target = 0

  advance(speed: number, input: number, dt: number, blocked: boolean, ceiling = 15) {
    const pressed = input > 0
    if (pressed && !this.down) this.queued = clamp(input)
    this.down = pressed
    if (blocked) {
      this.queued = 0
      this.age = Infinity
      return speed
    }
    const repeat = 0.6 + 3.4 * smooth((speed - 8.4) / 3.6)
    if ((this.queued && this.age >= duration) || (pressed && this.age >= repeat)) {
      const strength = this.queued || clamp(input)
      this.target = Math.min(ceiling, (this.queued ? 15 : 12) * strength)
      this.gain = (speed < 0.5 ? 2.3 : 3.3) * (this.queued ? 1.3 : 1) * strength + 0.42 * duration
      this.age = speed < 0.5 ? contact : 0
      this.queued = 0
    }
    const before = this.age
    this.age += dt
    if (before >= duration || speed >= Math.min(this.target, ceiling)) return speed
    return Math.min(
      ceiling,
      this.target,
      speed + this.gain * (progress(this.age) - progress(before)),
    )
  }
}

// Second press is held for balance. A rapid triple press must not
// accidentally start another manual. Times are monotonic seconds.
export class BalanceTap {
  private last = -Infinity
  private previous = -Infinity
  held = false
  press(time: number) {
    this.held = time - this.last <= 0.175 && this.last - this.previous > 0.4
    this.previous = this.last
    this.last = time
  }
  reset() {
    this.last = this.previous = -Infinity
    this.held = false
  }
}

// Touch Ride sets a pace. Releasing Brake remembers a slower pace or
// leaves the rider stopped until the next Ride press.
export class Cruise {
  target = 0
  private braking = false
  private rolling = false

  update(speed: number, input: number, riding: boolean) {
    if (input > 0) this.target = 12
    if (!this.target) return input
    this.rolling ||= speed >= 1.5
    if (input < 0) this.braking = true
    else if (this.braking) {
      this.braking = false
      this.target = input > 0 ? 12 : speed >= 1.5 ? Math.min(12, speed) : 0
    } else if (riding && this.rolling && speed < 1.5 && !input) this.target = 0
    if (!this.target) this.rolling = false
    return riding && input === 0 && speed < this.target - 0.5 ? 1 : input
  }
}

// Original mode starts from a standing rider who runs onto the board. Two
// measured strokes: the run up to 0.77 s, then a full push from 0.55 to 0.90 s.
const run = [
  [0, 0],
  [0.067, 0.36],
  [0.125, 1.44],
  [0.15, 2.52],
  [0.208, 3.48],
  [0.233, 3.6],
  [0.367, 3.6],
  [0.417, 4.68],
]
const runEnd = 0.767
export const stepOnEnd = 0.9
// No ordinary stroke until the second one has rolled out.
export const stepOnRoll = 1.3
export function stepOn(speed: number, time: number, dt: number) {
  const now = time + dt
  if (time < runEnd) {
    const i = run.findIndex(([t]) => t >= now)
    const [t1, v1] = run[i < 0 ? run.length - 1 : Math.max(1, i)]
    const [t0, v0] = i < 0 ? [0, v1] : run[Math.max(1, i) - 1]
    const pace = v0 + (v1 - v0) * clamp((now - t0) / (t1 - t0))
    speed = Math.max(speed, pace * clamp(now / 0.15))
  }
  const push = (t: number) => clamp((t - 0.55) / 0.35)
  return speed + 3.447 * (push(now) - push(time))
}
