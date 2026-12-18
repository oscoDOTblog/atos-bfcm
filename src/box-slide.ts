import { clamp } from './motion.ts'
import type { Controls } from './skate.ts'

export type BoxMove = 'Casper' | 'Nose Casper' | 'Primo'
export type SlideBox = { x: number; z: number; halfWidth: number; halfLength: number; top: number }

// Signed distance from the edges of the flat, tagged top. The beveled
// approach is rideable but never starts a slide.
export function margin(box: SlideBox, x: number, z: number) {
  return Math.min(box.halfWidth - Math.abs(x - box.x), box.halfLength - Math.abs(z - box.z))
}
export function onBox(box: SlideBox, x: number, y: number, z: number) {
  return Math.abs(y - box.top) < 0.025 && margin(box, x, z) >= 0
}

export class BoxSlide {
  readonly name: BoxMove
  state: 'entry' | 'slide' | 'exit' = 'entry'
  private rate = 0
  private degrees = 0
  private elapsed = 0
  constructor(input: Controls, name?: BoxMove) {
    this.name =
      name ?? (input.grab ? 'Primo' : input.manual || input.noseManual ? 'Nose Casper' : 'Casper')
  }
  // Degrees turned this slide, whichever way.
  get spun() {
    return Math.abs(this.degrees)
  }
  ride(turn: number, dt: number) {
    // The rider rotates around the board without steering the velocity.
    this.rate = clamp(this.rate * Math.exp(-dt) + turn * 900 * dt, -720, 720)
    this.degrees += this.rate * dt
    this.elapsed += dt
    if (this.elapsed >= 0.25) {
      this.elapsed -= 0.25
      return true
    }
    return false
  }
  pose(air: number, duration: number) {
    const t = clamp(air / Math.max(0.01, duration))
    const phase = this.state === 'entry' ? t : this.state === 'slide' ? 1 : 1 - t
    // Settle to the nearest full turn without rewinding accumulated spins.
    const degrees =
      this.degrees - (this.degrees - Math.round(this.degrees / 360) * 360) * (1 - phase)
    return { name: this.name, phase, degrees }
  }
}
