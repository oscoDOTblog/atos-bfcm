import { Recording, playback, type Tape } from './replay.ts'
import type { Run } from './run.ts'
import type { Controls } from './skate.ts'
import { step } from './skate.ts'
import { lineSpawn } from './course.ts'

declare const __RIDE_BUILD__: string

export function mountLab(current: () => Run, reset: (tape: Tape) => void) {
  let saved: Tape | undefined
  let trace: Recording | undefined
  let read: ReturnType<typeof playback> | undefined
  let frozen = false
  let classic = false
  let originalCamera = false
  const bar = document.createElement('div')
  bar.id = 'ride-lab'
  bar.style.cssText =
    'position:fixed;top:16%;left:2%;max-width:96%;font:bold 12px Arial;display:flex;flex-wrap:wrap;gap:3px;align-items:center;background:#181b33ed;padding:5px;border-radius:8px'
  const label = document.createElement('span')
  label.style.padding = '0 6px'
  label.textContent = 'Ride lab'
  bar.append(label)
  document.body.append(bar)

  function button(text: string, click: (b: HTMLButtonElement) => void) {
    const b = document.createElement('button')
    b.textContent = text
    b.style.cssText = 'padding:7px;border-radius:5px;color:#ffdf75'
    b.onclick = () => {
      b.blur()
      click(b)
    }
    bar.append(b)
  }
  function begin(tape: Tape, replay: boolean) {
    reset(tape)
    frozen = false
    trace = new Recording(current(), __RIDE_BUILD__)
    trace.tape.intended = tape.intended
    read = replay ? playback(tape) : undefined
    saved = replay ? tape : trace.tape
  }
  function gap(changes: [number, number][]) {
    begin(
      {
        build: __RIDE_BUILD__,
        start: { ...lineSpawn, y: 0 },
        course: 'Sunset Pier',
        ticks: 530,
        intended: [4, 5],
        timed: false,
        tricks: true,
        changes: changes.map(([tick, turn]) => ({ tick, input: { push: 1, turn, jump: false } })),
      },
      true,
    )
  }
  button('Rail gap', () => gap([[0, 0]]))
  button('S-turn', () =>
    gap([
      [0, 0],
      [247, 1],
      [253, -1],
      [259, 0],
    ]),
  )
  button('Record', () => begin(new Recording(current(), __RIDE_BUILD__).tape, false))
  button('Stop', () => {
    if (trace) frozen = true
  })
  button('Replay', () => {
    if (saved?.ticks) begin(saved, true)
  })
  button('Fast blend', (b) => {
    classic = !classic
    b.textContent = classic ? 'Old blend' : 'Fast blend'
  })
  button('New camera', (b) => {
    originalCamera = !originalCamera
    b.textContent = originalCamera ? 'Old camera' : 'New camera'
  })
  button('Save JSON', () => {
    if (!trace) return
    frozen = true
    const data = { tape: trace.tape, events: trace.events, classic, originalCamera }
    const link = document.createElement('a')
    link.href = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: 'application/json' }))
    link.download = 'tideline-ride.json'
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 1000)
  })

  return {
    get frozen() {
      return frozen
    },
    get classic() {
      return classic
    },
    get originalCamera() {
      return originalCamera
    },
    stop() {
      frozen = false
      trace = read = undefined
      label.textContent = 'Ride lab'
    },
    tick(input: Controls) {
      if (!trace) return current().tick(input)
      if (frozen) return
      const tick = trace.tape.ticks
      const controls = read ? read(tick) : input
      if (controls && tick < 120 / step && !current().finished) trace.tick(current(), controls)
    },
    frame(scrape: boolean) {
      if (!trace) return
      if (!frozen) trace.frame(current(), scrape)
      const tick = trace.tape.ticks
      frozen ||= (!!read && !read(tick)) || tick >= 120 / step || current().finished
      label.textContent = (frozen ? 'Done' : read ? 'Replay' : 'REC') + ' · ' + tick
    },
  }
}
