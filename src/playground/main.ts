import { step } from '../skate.ts'
import { Trial, course, layouts, correction, defaults } from './simulation.ts'

type Tuning = 'speed' | 'offset' | 'strength' | 'radius'
import { view } from './view.ts'
import { sounds } from './feel.ts'

const el = (id: string) => document.getElementById(id)!
const input = (id: string) => el(id) as HTMLInputElement
const buttons = (id: string) => Array.from(el(id).querySelectorAll('button'))
const models = buttons('models'),
  tracks = buttons('layouts')
const render = view(el('scene'))
const audio = sounds()
let landed = -Infinity
const setup = { ...defaults }
let track = course(layouts[0]),
  mode = 1,
  viewpoint = 0
let runs: Trial[],
  active = false,
  demo = false,
  auto = false,
  completed = false,
  jump = false
let elapsed = 0,
  previous = performance.now(),
  refresh = true,
  snap = true
const held = new Set<string>()
const params: [string, Tuning, (v: number) => string][] = [
  ['pace', 'speed', (v) => v.toFixed(1) + ' m/s'],
  ['offset', 'offset', (v) => v.toFixed(2) + ' m'],
  ['strength', 'strength', (v) => Math.round(v * 100) + '%'],
  ['radius', 'radius', (v) => v.toFixed(2) + ' m'],
]
function sliders() {
  for (const [id, key, format] of params) {
    const slider = input(id)
    slider.value = String(setup[key])
    slider.style.setProperty(
      '--value',
      (100 * (setup[key] - Number(slider.min))) / (Number(slider.max) - Number(slider.min)) + '%',
    )
    slider.disabled = mode === 0 && (key === 'strength' || key === 'radius')
    input('flow').disabled = mode === 0
    input('flow').checked = !!setup.flow
    slider.labels![0].querySelector('output')!.textContent = format(setup[key])
  }
}
function clear() {
  jump = false
  held.clear()
  document.querySelectorAll('#touch .active').forEach((b) => b.classList.remove('active'))
  if (!demo && !auto) for (const trial of runs) trial.rider.cancelJump()
}
function play(on: boolean) {
  active = on
  elapsed = 0
  previous = performance.now()
  if (!on) clear()
  el('play').setAttribute('aria-label', on ? 'Pause' : 'Play')
  el('playIcon').setAttribute('d', on ? 'M5 4h5v16H5zM14 4h5v16h-5z' : 'M6 3v18l14-9Z')
  refresh = true
}
function reset(test = false, line = false) {
  runs = [new Trial(track, setup, false), new Trial(track, setup, true)]
  demo = test
  auto = line
  completed = false
  clear()
  play(test || line)
  refresh = snap = true
}
function advance() {
  const tick = runs[0].tick
  const controls = demo
    ? correction(tick)
    : {
        turn: Number(held.has('KeyD')) - Number(held.has('KeyA')),
        push: Number(held.has('KeyW')) - Number(held.has('KeyS')),
        crouch: held.has('Space'),
        jump,
      }
  // Ride line drives each rider from its own state.
  for (const trial of runs) trial.advance(auto ? trial.line() : controls)
  jump = false
  const out = (t: Trial) => Math.abs(t.rider.z) > 29 || Math.abs(t.rider.x) > 20
  if ((demo && tick + 1 >= 120) || (!track.endless && runs.some(out))) {
    completed = true
    play(false)
  }
  refresh = true
}
function toggle() {
  if (completed) {
    reset(demo, auto)
    play(true)
  } else play(!active)
}
function next() {
  if (completed) reset(demo, auto)
  play(false)
  advance()
}
function choose(index: number) {
  mode = index
  models.forEach((b, i) => b.setAttribute('aria-pressed', String(i === mode)))
  sliders()
  refresh = snap = true
}
function camera() {
  viewpoint = (viewpoint + 1) % 3
  el('camera').querySelector('span')!.textContent = ['Angle', 'Chase', 'Side'][viewpoint]
  refresh = snap = true
}
models.forEach((b, i) => (b.onclick = () => choose(i)))
function layout(i: number) {
  track = course(layouts[i])
  tracks.forEach((b, j) => b.setAttribute('aria-pressed', String(i === j)))
  reset()
}
tracks.forEach((b, i) => (b.onclick = () => layout(i)))
for (const [id, key] of params)
  input(id).oninput = () => {
    setup[key] = Number(input(id).value)
    sliders()
    if (key === 'speed' || key === 'offset' || completed || demo) reset()
    refresh = true
  }
el('reset').onclick = () => {
  Object.assign(setup, defaults)
  sliders()
  reset()
}
el('demo').onclick = () => reset(true)
el('line').onclick = () => reset(false, true)
input('flow').onchange = () => {
  setup.flow = input('flow').checked
  reset()
}
el('camera').onclick = camera
el('play').onclick = toggle
el('restart').onclick = () => reset()
el('frame').onclick = next
for (const id of ['zone', 'arc']) input(id).onchange = () => (refresh = true)
input('sound').onchange = () => (audio.enabled = input('sound').checked)
for (const type of ['keydown', 'pointerdown'])
  document.addEventListener(type, () => audio.unlock(), { capture: true })
window.addEventListener('resize', () => (refresh = true))
new ResizeObserver(() => (refresh = true)).observe(el('scene'))

function down(key: string) {
  if (demo || auto || completed) reset()
  if (!active) play(true)
  held.add(key)
}
function up(key: string) {
  if (held.delete(key) && key === 'Space') jump = true
}
const keys: Record<string, string> = {
  ArrowLeft: 'KeyA',
  ArrowRight: 'KeyD',
  ArrowUp: 'KeyW',
  ArrowDown: 'KeyS',
}
document.addEventListener('keydown', (e) => {
  if (e.altKey || e.metaKey || e.ctrlKey) return
  if (e.target instanceof HTMLSelectElement || e.target instanceof HTMLInputElement) {
    if (e.code.startsWith('Arrow') || e.code === 'Space') return
  }
  if (e.code === 'Space' && e.target instanceof HTMLButtonElement) return
  const action = keys[e.code] ?? e.code
  if (!['KeyA', 'KeyD', 'KeyW', 'KeyS', 'Space', 'KeyR', 'Period', 'KeyP', 'KeyC'].includes(action))
    return
  e.preventDefault()
  if (e.repeat) return
  if (action === 'KeyR') reset()
  else if (action === 'KeyP') toggle()
  else if (action === 'Period') next()
  else if (action === 'KeyC') camera()
  else down(action)
})
document.addEventListener('keyup', (e) => up(keys[e.code] ?? e.code))
// Leave keyboard navigation intact while returning focus to the board after a click.
document.addEventListener('click', (e) => {
  if (e.detail > 0 && e.target instanceof Element)
    e.target.closest<HTMLElement>('button,select,input')?.blur()
})
document.querySelectorAll<HTMLButtonElement>('[data-key]').forEach((b) => {
  const key = b.dataset.key!
  b.onpointerdown = (e) => {
    b.setPointerCapture(e.pointerId)
    down(key)
    b.classList.add('active')
  }
  b.onpointerup = () => up(key)
  b.onlostpointercapture = () => {
    if (held.delete(key) && key === 'Space') for (const t of runs) t.rider.cancelJump()
    b.classList.remove('active')
  }
})
window.addEventListener('blur', () => play(false))
document.addEventListener('visibilitychange', () => {
  if (document.hidden) play(false)
})
function draw(dt: number) {
  const t = runs[mode],
    r = t.rider
  const cues = t.cues.splice(0)
  if (cues.some((c) => c.kind === 'land' && c.clean)) landed = performance.now()
  for (const other of runs) other.cues.length = 0
  for (const cue of cues) audio.cue(cue)
  const rate = Number((el('rate') as HTMLSelectElement).value)
  render(
    track,
    r,
    viewpoint,
    input('arc').checked,
    input('zone').checked,
    dt,
    snap,
    cues,
    active ? dt * rate : 0,
  )
  snap = false
  el('state').textContent = t.state
  el('speed').textContent = r.speed.toFixed(1)
  el('tick').textContent = 'Tick ' + t.tick
  el('summary').hidden = demo
  el('results').hidden = !demo
  if (demo)
    runs.forEach((trial, i) => {
      const output = el(i ? 'candidate' : 'initial')
      output.textContent = trial.result
      output.classList.toggle('caught', trial.firstCatch !== undefined)
    })
  let message = ''
  const count = r.boosts + (r.boosts === 1 ? ' boost' : ' boosts')
  const laps = track.loop ? ' · Lap ' + (t.laps + 1) + ' · ' + count : ''
  if (completed) message = demo ? 'Switch controllers to compare' : 'End of lane · Restart to ride'
  else if (!t.tick) message = (r.assist?.flow ? 'Press' : 'Tap') + ' Jump or Space to launch'
  else if (!active) message = 'Paused · Step one tick or resume'
  else if (demo) message = '100 ms steering test'
  else if (r.boosting) message = 'Jump now for a boost' + laps
  else if (auto)
    message =
      'Ride line' +
      (laps || (track.terrain ? ' · ' + r.reverts + (r.reverts === 1 ? ' revert' : ' reverts') : ' · ' + count))
  else if (r.declinedRail) message = 'Steering cancelled the catch'
  else if (r.charge > 0) message = 'Release to jump · ' + Math.round(r.charge * 100) + '%'
  else if (r.rail) message = 'On rail · Jump to pop off' + laps
  else if (!r.air && t.clean && performance.now() - landed < 700) message = 'Clean landing · ' + t.clean
  else if (r.railTarget) message = 'Rail ' + (track.rails.indexOf(r.railTarget.rail) + 1) + ' targeted'
  el('caption').textContent = message
  el('caption').classList.toggle('boost', r.boosting && active)
  el('caption').hidden = !message
}
function loop(now: number) {
  const dt = Math.max(0, Math.min(0.1, (now - previous) / 1000))
  previous = now
  if (active) {
    elapsed += dt * Number((el('rate') as HTMLSelectElement).value)
    while (active && elapsed >= step) {
      elapsed -= step
      advance()
    }
  }
  if (refresh) {
    refresh = false
    draw(dt)
  }
  audio.update(runs[mode].rider, active && !document.hidden, (rail) => track.concrete.has(rail))
  requestAnimationFrame(loop)
}
reset()
choose(1)
requestAnimationFrame(loop)
