import { pier, spawn, tokens } from './course.ts'
import { floorAt } from './terrain.ts'
import { Rider, step, type Controls } from './skate.ts'

export class Run {
  rider: Rider
  readonly start: typeof spawn

  constructor(start = spawn) {
    this.start = start
    this.rider = new Rider(pier, start.x, start.z)
    this.rider.yaw = start.yaw
  }

  collected = new Set<number>()
  score = 0
  combo = 0
  chain = 0
  last = ''
  flash = 0
  remaining = 90
  started = false
  finished = false
  laps = 0
  timed = false
  sound: (hz: number) => void = () => {}
  award = (name: string, points: number) => {
    this.combo = Math.min(8, this.combo + 1)
    this.chain = 2.6
    const earned = points * this.combo
    this.score += earned
    this.last = name + '  +' + earned
    this.flash = 1.1
    this.sound(380 + this.combo * 65)
  }
  tick(input: Controls) {
    if (this.finished) return
    if (input.push > 0 || input.jump || input.crouch) this.started = true
    if (this.timed && this.started && (this.remaining -= step) <= 1e-8) {
      this.finished = true
      this.remaining = 0
      return
    }
    if ((this.chain -= step) <= 0) this.combo = 0
    this.flash -= step
    const r = this.rider
    if (input.jump && !r.air) this.sound(185)
    r.tick(pier, input, this.award)
    tokens.forEach(([x, z], i) => {
      if (
        !this.collected.has(i) &&
        Math.hypot(x - r.x, z - r.z) < 1.35 &&
        Math.abs(r.y - pier.height(x, z)) < 4.5 &&
        // A chip in the underpass belongs to the lower route.
        floorAt(pier, x, z, r.y) <= pier.height(x, z) + 0.15
      ) {
        this.collected.add(i)
        this.award('Sun chip', 100)
        if (this.collected.size === tokens.length) {
          this.laps++
          this.award('Full set', 1000)
          this.collected.clear()
        }
      }
    })
  }
}
