import type { Rail } from './rails.ts'
import type { Rider } from './skate.ts'

// Presentation cues raised by a simulation tick. Hosts drain them for sound
// and effects. Nothing here feeds back into physics.
export type Cue =
  | { kind: 'land'; impact: number; clean: boolean }
  | { kind: 'catch'; concrete: boolean }
  | { kind: 'boost' }
  | { kind: 'revert' }

// Settings for the 3A.13–3A.17 rider, shared by the playground and the pier.
export const flowAssist = { radius: 1.25, strength: 0.85, flow: true }

export class Cues {
  list: Cue[] = []
  // Landings of at least 0.3 s with no twist to correct and a soft impact.
  clean = 0
  private flight = 0
  private boosts = 0
  private reverts = 0
  before(r: Rider) {
    this.flight = r.air
    this.boosts = r.boosts
    this.reverts = r.reverts
  }
  after(r: Rider, concrete: (rail: Rail) => boolean = () => false) {
    if (r.boosts > this.boosts) this.list.push({ kind: 'boost' })
    if (r.reverts > this.reverts) this.list.push({ kind: 'revert' })
    if (this.flight && !r.air) {
      if (r.rail) this.list.push({ kind: 'catch', concrete: concrete(r.rail) })
      else {
        const clean = this.flight >= 0.3 && !r.landingTwist && r.compression < 0.75
        if (clean) this.clean++
        this.list.push({ kind: 'land', impact: r.compression, clean })
      }
    }
    if (this.list.length > 32) this.list.splice(0, this.list.length - 32)
  }
}
