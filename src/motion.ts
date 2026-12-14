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

  advance(speed: number, input: number, dt: number, blocked: boolean) {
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
      this.target = (this.queued ? 15 : 12) * strength
      this.gain = (speed < 0.5 ? 2.3 : 3.3) * (this.queued ? 1.3 : 1) * strength + 0.42 * duration
      this.age = speed < 0.5 ? contact : 0
      this.queued = 0
    }
    const before = this.age
    this.age += dt
    if (before >= duration || speed >= this.target) return speed
    return Math.min(this.target, speed + this.gain * (progress(this.age) - progress(before)))
  }
}
