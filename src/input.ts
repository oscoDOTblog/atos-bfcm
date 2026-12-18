// Touch and gamepad reading, kept apart from the page so it can be tested.

// One finger on the right of the screen. Holding it crouches. A quick flick
// up jumps at once, and so does letting go.
export class Flick {
  id: number | null = null
  private flicked = false
  private samples: { x: number; y: number; t: number }[] = []
  get crouch() {
    return this.id !== null && !this.flicked
  }
  down(id: number, x: number, y: number, t: number) {
    if (this.id !== null) return false
    this.id = id
    this.flicked = false
    this.samples = [{ x, y, t }]
    return true
  }
  // True once, when the finger has just flicked up: 32 px within 120 ms,
  // at 0.4 px/ms or more, and more up than sideways.
  move(id: number, x: number, y: number, t: number) {
    if (id !== this.id || this.flicked) return false
    this.flicked = this.samples.some((s) => {
      const dt = t - s.t,
        up = s.y - y
      return dt > 0 && dt <= 120 && up >= 32 && up / dt >= 0.4 && up >= 1.2 * Math.abs(x - s.x)
    })
    this.note(x, y, t)
    return this.flicked
  }
  // Call every frame, so a still finger has a recent place to flick from.
  rest(t: number) {
    const last = this.samples.at(-1)
    if (this.id !== null && last) this.note(last.x, last.y, t)
  }
  private note(x: number, y: number, t: number) {
    // Events can reach a busy page late, so keep more than the flick needs.
    this.samples = this.samples.filter((s) => t - s.t <= 500)
    this.samples.push({ x, y, t })
  }
  // True if letting go should jump. A flick already has.
  up(id: number) {
    if (id !== this.id) return false
    const jump = !this.flicked
    this.id = null
    return jump
  }
}

export interface PadState {
  turn: number
  // Right stick, -1 to 1.
  lookX: number
  lookY: number
  up: boolean
  down: boolean
  jump: boolean
  menu: boolean
  reset: boolean
}
type Pad = { axes: readonly number[]; buttons: readonly { pressed: boolean }[] }

// Standard layout. The left stick or D-pad steers, pushes and brakes. The face
// buttons, shoulders and triggers all jump, except Y, which resets.
export function readPad(pad: Pad, before?: PadState): PadState {
  const [x = 0, y = 0, lookX = 0, lookY = 0] = pad.axes
  const on = (i: number) => !!pad.buttons[i]?.pressed
  // Once a direction is held it takes less to keep it.
  const held = (value: number, was?: boolean) => value > (was ? 0.3 : 0.5)
  const arrows = Number(on(15)) - Number(on(14))
  return {
    turn: arrows || (Math.abs(x) > 0.12 ? x : 0),
    lookX,
    lookY,
    up: on(12) || held(-y, before?.up),
    down: on(13) || held(y, before?.down),
    jump: [0, 1, 2, 4, 5, 6, 7].some(on),
    menu: on(9),
    reset: on(3),
  }
}
