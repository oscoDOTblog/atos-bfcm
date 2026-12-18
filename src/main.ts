import { World, createSystem, SessionMode } from '@iwsdk/core'
import * as T from 'three'
import { step } from './skate.ts'
import { BalanceTap, speedLimit } from './motion.ts'
import {
  bridgeSpawn,
  cableSpawn,
  boxSpawn,
  lineSpawn,
  wallSpawn,
  rollSpawn,
  bowlSpawn,
  copingSpawn,
  pier,
  spawn,
  tokens,
} from './course.ts'
import { bridge } from './bridge.ts'
import { dockStarts, dockSurfaces, dockyard, skyline } from './dockyard.ts'
import { buildDockyard } from './dockyard-view.ts'
import { Trial, challenges, gateRun, pointsRun, type Progress, type Race } from './goals.ts'
import { Flick, readPad, type PadState } from './input.ts'
import { vrHud, type HudState } from './vr-hud.ts'
import { FreeLook, offsetOf, orbitOf, stickPixelsFor } from './look.ts'
import { contact } from './terrain.ts'
import { bankDelay, spinPoints, type TrickPose } from './tricks.ts'
import { easeSteer } from './original.ts'
import { Run, type Park, type Start } from './run.ts'
import { skater } from './avatar.ts'
import { backdrop, buildPier } from './park.ts'
import { Cable } from './rails.ts'
import { drawCables, railFeedback, grindSound } from './rail-feedback.ts'
import { connect } from './peers.ts'
import { sounds } from './playground/feel.ts'

const el = (id: string) => document.getElementById(id)!
const menu = el('menu') as HTMLDialogElement
let lab: ReturnType<typeof import('./ride-lab.ts').mountLab> | undefined
// 3A.18: opt in to the Flow rider with ?flow or the pause menu.
let flow = false
try {
  flow = localStorage.getItem('pier-flow') === '1'
} catch {}
if (new URLSearchParams(location.search).has('flow')) flow = true
type Mode = 'free' | 'trial' | 'tricks' | 'original'
const feel = sounds()
const query = new URLSearchParams(location.search)
// Goals are saved on this device.
function load<V>(key: string, fallback: V): V {
  try {
    return (JSON.parse(localStorage.getItem(key) ?? 'null') as V) ?? fallback
  } catch {
    return fallback
  }
}
function save(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {}
}
const progress = load<Progress>('dock-goals', {})
const bestOf = (race: Race) => load<number | null>('dock-best-' + race.name, null)
const parkOf = (r: Run): Park => (r.course === dockyard ? 'dockyard' : 'pier')
let run = query.has('dockyard')
    ? new Run(dockStarts.plaza, false, false, true, undefined, 'dockyard', progress)
    : new Run(spawn, false, flow, query.has('original')),
  audio: AudioContext | undefined,
  scrape: ReturnType<typeof grindSound> | undefined,
  muted = false
let queued = false,
  touchRide = false,
  latePress = false,
  exitTap = false,
  flipTap = false,
  pushTap = false,
  heldTrigger: XRInputSource | undefined,
  elapsed = 0,
  best = 0
// Flow changes the physics, so its timed best is kept separately.
const bestKey = () => (flow ? 'pier-best-flow' : 'pier-best')
function loadBest() {
  try {
    best = Number(localStorage.getItem(bestKey())) || 0
  } catch {
    best = 0
  }
}
loadBest()
const keys = new Set<string>()
const frontTap = new BalanceTap(),
  rearTap = new BalanceTap()
function balanceKey(code: string) {
  if (code === 'KeyW' || code === 'ArrowUp') return frontTap
  if (code === 'KeyS' || code === 'ArrowDown') return rearTap
}
const unlock = () => {
  if (!muted && window.AudioContext) {
    audio ??= new AudioContext()
    if (audio.state === 'suspended') void audio.resume()
    if (flow || run.original) feel.unlock()
  }
}
function note(hz: number) {
  if (!audio || muted) return
  const tone = audio.createOscillator(),
    v = audio.createGain(),
    now = audio.currentTime
  tone.frequency.value = hz
  tone.frequency.exponentialRampToValueAtTime(hz * 1.5, now + 0.09)
  v.gain.value = 0.06
  v.gain.exponentialRampToValueAtTime(0.0001, now + 0.2)
  tone.connect(v).connect(audio.destination)
  tone.start()
  tone.stop(now + 0.21)
}
run.sound = note
function release() {
  scrape?.(0)
  run.rider.cancelJump()
  touchRide = false
  heldTrigger = undefined
  lab?.stop()
  keys.clear()
  frontTap.reset()
  rearTap.reset()
  queued = pushTap = flipTap = latePress = exitTap = false
  document.querySelectorAll('.pressed').forEach((b) => b.classList.remove('pressed'))
}
function currentMode(): Mode {
  return run.original ? 'original' : run.tricks ? 'tricks' : run.timed ? 'trial' : 'free'
}
// Practice starts are untimed. They keep the rules you are playing with.
const practiceMode = () => (run.timed ? 'free' : currentMode())
function showMode() {
  const mode = currentMode()
  const names = {
    free: 'FREE SKATE',
    trial: 'SCORE ATTACK',
    tricks: 'TRICK SESSION',
    original: 'ORIGINAL',
  }
  el('hud').classList.toggle('tricks', mode === 'tricks')
  el('hud').classList.toggle('original', mode === 'original')
  el('mode').textContent = names[mode] + (run.flow ? ' · FLOW' : '')
  el('place').textContent = el('menuPlace').textContent =
    parkOf(run) === 'dockyard' ? 'DOCKYARD' : 'SUNSET PIER'
  document.title = 'Tideline • ' + (parkOf(run) === 'dockyard' ? 'Dockyard' : 'Sunset Pier')
  flowLabel()
}
let lastRace: Race | undefined
function restart(
  mode: Mode,
  start: Start = spawn,
  seed?: number,
  park: Park = 'pier',
  race?: Race,
) {
  release()
  lastRace = race
  run = new Run(start, mode === 'tricks', flow, mode === 'original', seed, park, progress)
  run.timed = mode === 'trial'
  if (race) {
    run.trial = new Trial(race, bestOf(race))
    // Roll away from the countdown instead of stepping on after it.
    run.rider.standing = false
  }
  banner('', '')
  run.sound = note
  elapsed = 0
  showMode()
  unlock()
  menu.close()
}
function pause() {
  release()
  el('resume').hidden = el('recover').hidden = run.finished
  el('title').textContent = run.finished ? 'Time’s up!' : 'Paused'
  const mode = practiceMode()
  el('tips').hidden = mode !== 'free'
  el('trickTips').hidden = mode !== 'tricks'
  el('originalTips').hidden = mode !== 'original'
  // Flow is a different rider. Original mode has its own rules.
  el('flowRider').hidden = mode === 'original'
  const docked = parkOf(run) === 'dockyard'
  el('pierStarts').hidden = docked
  el('dockGoals').hidden = el('dockStarts').hidden = !docked
  if (docked) listGoals()
  el('starts').textContent =
    mode === 'original'
      ? 'ORIGINAL STARTS'
      : mode === 'tricks'
        ? 'TRICK STARTS'
        : 'FREE SKATE STARTS'
  el('result').textContent = run.tricks
    ? run.score.toLocaleString() +
      ' pts · ' +
      Math.round(run.tricks.combo.pending).toLocaleString() +
      ' unbanked'
    : run.score.toLocaleString() +
      ' pts · ' +
      run.laps +
      ' full sets · Timed best ' +
      best.toLocaleString()
  el('trial').classList.toggle('primary', run.finished)
  menu.showModal()
}
menu.oncancel = (e) => {
  if (run.finished) e.preventDefault()
}
el('pause').onclick = pause
el('resume').onclick = () => menu.close()
el('original').onclick = () => restart('original')
el('dockyard').onclick = () => restart('original', dockStarts.plaza, undefined, 'dockyard')
const race = (r: Race) => restart('original', r.start, undefined, 'dockyard', r)
el('gateRun').onclick = () => race(gateRun)
el('pointsRun').onclick = () => race(pointsRun)
for (const b of document.querySelectorAll<HTMLButtonElement>('[data-dock]'))
  b.onclick = () =>
    restart(
      'original',
      dockStarts[b.dataset.dock as keyof typeof dockStarts],
      undefined,
      'dockyard',
    )
const clock = (s: number) => Math.floor(s / 60) + ':' + (s % 60).toFixed(2).padStart(5, '0')
function listGoals() {
  const have = run.goals!.have
  el('goalCount').textContent = run.goals!.done + ' OF ' + challenges.length + ' CHALLENGES'
  el('goalList').replaceChildren(
    ...challenges.map((c) => {
      const row = document.createElement('li')
      const value = have[c.id] ?? 0
      row.className = value >= c.of ? 'done' : ''
      row.textContent = c.text
      if (value && value < c.of) {
        const note = document.createElement('span')
        note.textContent = ' ' + value.toLocaleString() + '/' + c.of.toLocaleString()
        row.append(note)
      }
      return row
    }),
  )
  const gates = bestOf(gateRun),
    points = bestOf(pointsRun)
  el('gateBest').textContent = gates === null ? '13 gates' : 'Best ' + clock(gates)
  el('pointsBest').textContent = points === null ? '60 seconds' : 'Best ' + points.toLocaleString()
}
let bannerUntil = 0
function banner(kicker: string, text: string, seconds = 0, small = false) {
  el('banner').classList.toggle('small', small)
  el('banner').hidden = !text
  el('bannerKicker').textContent = kicker
  el('bannerText').textContent = text
  bannerUntil = seconds ? performance.now() + seconds * 1000 : 0
}
// Countdown, gate splits, results and finished challenges.
let shownPhase = '',
  shownCount = 0,
  shownGate = 0
function follow(trial: Trial | undefined) {
  for (const id of run.goals?.fresh.splice(0) ?? []) {
    const { text } = challenges.find((c) => c.id === id)!
    banner('Challenge complete · ' + run.goals!.done + '/' + challenges.length, text, 3.6, true)
    note(880)
  }
  const have = run.goals?.have
  if (have && challenges.some((c) => have[c.id] !== progress[c.id])) {
    Object.assign(progress, have)
    save('dock-goals', progress)
  }
  el('race').hidden = !trial
  if (!trial) {
    shownPhase = ''
    shownCount = shownGate = 0
    return
  }
  const { race: r, phase, count, next } = trial
  el('raceTime').textContent =
    r.kind === 'gates' ? clock(trial.total) : trial.points.toLocaleString()
  el('raceGoal').textContent =
    r.kind === 'gates'
      ? 'GATE ' + Math.min(next + 1, r.gates.length) + '/' + r.gates.length
      : 'OF ' + trial.goal.toLocaleString()
  el('raceLeft').textContent = trial.left.toFixed(1)
  el('raceLeft').classList.toggle('low', trial.left < 4 && phase === 'running')
  const g = r.gates[next]
  el('arrow').hidden = !g || phase !== 'running'
  if (g) {
    const way = Math.atan2(g.x - run.rider.x, run.rider.z - g.z)
    el('arrow').style.transform = 'rotate(' + (way - viewYaw) + 'rad)'
  }
  if (count !== shownCount) {
    shownCount = count
    if (count) {
      banner(r.kind === 'gates' ? 'Gate run' : 'Score 10,000', String(count), 1.1)
      note(440)
    }
  }
  if (next > shownGate && phase === 'running') note(520 + next * 25)
  shownGate = next
  if (phase === shownPhase) return
  shownPhase = phase
  if (phase === 'running') {
    banner('', 'Go!', 0.8)
    note(880)
  } else if (trial.over) {
    const won = phase === 'done'
    const result = r.kind === 'gates' ? clock(trial.total) : trial.points.toLocaleString() + ' pts'
    if (trial.newBest) save('dock-best-' + r.name, trial.best)
    banner(
      won ? (trial.newBest ? 'New best' : 'Finished') : 'Out of time',
      won || r.kind === 'points' ? result : 'Gate ' + next + ' of ' + r.gates.length,
      3.4,
    )
    note(won ? 990 : 220)
  }
}
el('tricks').onclick = () => restart('tricks')
el('trial').onclick = () => restart('trial')
el('free').onclick = () => restart('free')
el('bridge').onclick = () => restart(practiceMode(), bridgeSpawn)
el('box').onclick = () => restart(practiceMode(), boxSpawn)
el('cables').onclick = () => restart(practiceMode(), cableSpawn)
el('roll').onclick = () => restart(practiceMode(), rollSpawn)
el('lines').onclick = () => restart(practiceMode(), lineSpawn)
el('bowls').onclick = () => restart(practiceMode(), bowlSpawn)
el('coping').onclick = () => restart(practiceMode(), copingSpawn)
el('wall').onclick = () => restart(practiceMode(), wallSpawn)
function flowLabel() {
  el('flowRider').textContent = 'Flow rider · ' + (flow ? 'On' : 'Off')
  el('flowRider').setAttribute('aria-pressed', String(flow))
  // Flow takes off on the press. Holding only adds height.
  el('jumpHint').textContent = run.flow ? 'Jump' : 'Hold & release'
}
showMode()
el('flowRider').onclick = () => {
  flow = !flow
  try {
    localStorage.setItem('pier-flow', flow ? '1' : '0')
  } catch {}
  loadBest()
  restart(practiceMode(), run.start)
}
el('recover').onclick = () => {
  run.recover()
  menu.close()
}
el('sound').onclick = () => {
  muted = !muted
  feel.enabled = !muted
  el('sound').classList.toggle('off', muted)
  unlock()
  note(520)
}
// Same park, start and race.
function again() {
  restart(currentMode(), run.start, undefined, parkOf(run), lastRace)
}
function press(code: string) {
  if (menu.open) return
  unlock()
  if (code === 'Escape') pause()
  else if (code === 'Backspace') {
    release()
    run.recover()
  } else if (code === 'Enter' && run.rider.box?.state === 'slide') exitTap = true
  else if (code === 'KeyR') again()
  else {
    // A quick tap can start and finish between two display frames.
    if (run.tricks) balanceKey(code)?.press(performance.now() / 1000)
    if (code === 'Space') {
      latePress =
        !!run.tricks &&
        !run.original &&
        !run.rider.box &&
        run.rider.air > 0.25 &&
        (run.rider.trickWindow ?? 0) >= 0.3
    }
    if (code === 'KeyJ' || (code === 'Space' && latePress)) flipTap = true
    if (code === 'KeyW' || code === 'ArrowUp') pushTap = true
    keys.add(code)
    if (run.tricks) trickButtons.get(code)?.classList.add('pressed')
  }
}
const trickButtons = new Map(
  Array.from(document.querySelectorAll<HTMLButtonElement>('#trickKeys button'), (b) => [
    b.dataset.key!,
    b,
  ]),
)
function lift(code: string) {
  const tap = balanceKey(code)
  if (tap) tap.held = false
  trickButtons.get(code)?.classList.remove('pressed')
  if (keys.delete(code) && code === 'Space') {
    if (!menu.open && !latePress) queued = true
    latePress = false
  }
}
window.addEventListener('keydown', (e) => {
  if (menu.open) return
  if (
    (e.code === 'Enter' && run.rider.box?.state === 'slide') ||
    e.code === 'Backspace' ||
    e.code === 'Space' ||
    e.code === 'Escape' ||
    e.code.startsWith('Arrow')
  )
    e.preventDefault()
  if (e.code === 'KeyW' || e.code === 'KeyS' || e.code.startsWith('Arrow')) touchRide = false
  if (!e.repeat) press(e.code)
})
window.addEventListener('keyup', (e) => lift(e.code))
for (const b of document.querySelectorAll<HTMLButtonElement>('[data-key]')) {
  b.onpointerdown = (e) => {
    if (b.dataset.key === 'KeyW') touchRide = e.pointerType === 'touch'
    b.setPointerCapture(e.pointerId)
    b.classList.add('pressed')
    press(b.dataset.key!)
  }
  b.onpointerup = () => lift(b.dataset.key!)
  b.onpointercancel = () => {
    touchRide = false
  }
  b.onlostpointercapture = () => {
    if (b.dataset.key === 'Space' && keys.has('Space')) {
      run.rider.cancelJump()
      latePress = false
    }
    const tap = balanceKey(b.dataset.key!)
    if (tap) tap.held = false
    keys.delete(b.dataset.key!)
    b.classList.remove('pressed')
  }
}
window.addEventListener('blur', release)
document.addEventListener('visibilitychange', () => {
  if (document.hidden && run.started && !menu.open && !inVR) pause()
})
// Original mode also jumps from the right half of a touchscreen.
const flick = new Flick()
const world = el('world')
// Orbit the camera with a mouse drag or the wheel while standing still.
const look = new FreeLook()
let dragging: { id: number; x: number; y: number } | undefined
world.addEventListener('pointerdown', (e) => {
  if (e.pointerType !== 'mouse' || (e.button !== 0 && e.button !== 2)) return
  if ((e.target as Element).tagName !== 'CANVAS') return
  dragging = { id: e.pointerId, x: e.clientX, y: e.clientY }
})
addEventListener('pointermove', (e) => {
  if (!dragging || e.pointerId !== dragging.id) return
  look.drag(e.clientX - dragging.x, e.clientY - dragging.y)
  dragging.x = e.clientX
  dragging.y = e.clientY
})
addEventListener('pointerup', (e) => {
  if (e.pointerType === 'mouse' && e.buttons === 0) dragging = undefined
})
addEventListener('blur', () => (dragging = undefined))
world.addEventListener('contextmenu', (e) => e.preventDefault())
world.addEventListener(
  'wheel',
  (e) => {
    if ((e.target as Element).tagName !== 'CANVAS') return
    e.preventDefault()
    look.zoom(e.deltaY * (e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 800 : 1))
  },
  { passive: false },
)
world.addEventListener('pointerdown', (e) => {
  if (e.pointerType !== 'touch' || !run.original || menu.open) return
  if (e.clientX < innerWidth / 2 || !flick.down(e.pointerId, e.clientX, e.clientY, e.timeStamp))
    return
  world.setPointerCapture(e.pointerId)
  press('Space')
})
world.addEventListener('pointermove', (e) => {
  for (const p of e.getCoalescedEvents?.().length ? e.getCoalescedEvents() : [e])
    if (flick.move(e.pointerId, p.clientX, p.clientY, p.timeStamp)) lift('Space')
})
world.addEventListener('pointerup', (e) => {
  if (flick.up(e.pointerId)) lift('Space')
})
world.addEventListener('pointercancel', (e) => {
  if (!flick.up(e.pointerId)) return
  run.rider.cancelJump()
  keys.delete('Space')
})
// A gamepad presses the same keys a keyboard would, and steers by how far the
// stick is held. Buttons held since before a menu opened do not count.
let pad: PadState | undefined
function readGamepad() {
  const live = Array.from(navigator.getGamepads?.() ?? []).find(
    (p) => p?.connected && p.mapping !== 'xr-standard',
  )
  const before = pad
  pad = live ? readPad(live, before) : undefined
  if (!before && !pad) return
  const edge = (key: 'up' | 'down' | 'jump' | 'menu' | 'reset') =>
    Number(!!pad?.[key]) - Number(!!before?.[key])
  if (menu.open) {
    const items = Array.from(menu.querySelectorAll<HTMLButtonElement>('button')).filter(
      (b) => b.offsetParent,
    )
    const at = items.indexOf(document.activeElement as HTMLButtonElement)
    if (edge('down') > 0) items[(at + 1) % items.length]?.focus()
    if (edge('up') > 0) items[(at - 1 + items.length) % items.length]?.focus()
    if (edge('jump') > 0) items[at]?.click()
    else if (edge('menu') > 0 && !run.finished) menu.close()
    return
  }
  if (edge('menu') > 0) return pause()
  if (edge('reset') > 0) return press('Backspace')
  for (const [key, code] of [
    ['up', 'KeyW'],
    ['down', 'KeyS'],
    ['jump', 'Space'],
  ] as const) {
    if (edge(key) > 0) press(code)
    else if (edge(key) < 0 && keys.has(code)) lift(code)
  }
}
let inVR = false
let viewYaw = 0
let keySteer = 0,
  steeredAt = 0
function controls(session?: XRSession, headYaw = 0) {
  const held = (a: string, b: string) => Number(keys.has(a) || keys.has(b))
  let turn = held('KeyD', 'ArrowRight') - held('KeyA', 'ArrowLeft')
  if (run.original) {
    const now = performance.now() / 1000
    // Between rails steering is immediate.
    keySteer = run.rider.quickSteer ? turn : easeSteer(keySteer, turn, now - steeredAt)
    turn = keySteer
    steeredAt = now
  }
  if (pad && Math.abs(pad.turn) > Math.abs(turn)) turn = pad.turn
  let push = (pushTap ? 1 : held('KeyW', 'ArrowUp')) - held('KeyS', 'ArrowDown')
  let trigger: XRInputSource | undefined
  let tracked = false
  let flip = keys.has('KeyJ'),
    grab = keys.has('KeyK'),
    spin = keys.has('KeyL'),
    manual = keys.has('KeyM') || rearTap.held
  const noseManual = frontTap.held
  if (noseManual || rearTap.held) push = 0
  if (session)
    for (const source of session.inputSources) {
      const pad = source.gamepad
      if (!pad) continue
      if (source.handedness === 'left') {
        const [x, y] = pad.axes.slice(-2)
        const strength = Math.hypot(x, y)
        if (strength > 0.12) {
          const angle = headYaw + Math.atan2(x, -y) - run.rider.yaw
          turn = Math.atan2(Math.sin(angle), Math.cos(angle)) * 1.8
          push = Math.min(1, strength)
        } else push = -1
      }
      if (source.handedness === 'right') {
        flip ||= !!pad.buttons[4]?.pressed
        grab ||= !!pad.buttons[5]?.pressed
      } else if (source.handedness === 'left') {
        spin ||= !!pad.buttons[4]?.pressed
        manual ||= !!pad.buttons[5]?.pressed
      }
      if (source === heldTrigger) tracked = true
      if (pad.buttons[0]?.pressed) trigger = source
    }
  if (heldTrigger && !trigger) {
    if (tracked) queued = true
    else run.rider.cancelJump()
  }
  heldTrigger = trigger
  return {
    turn,
    push,
    flip,
    grab,
    spin,
    manual,
    noseManual,
    cruise: touchRide && !session,
    exitSlide: exitTap,
    jump: queued,
    crouch: (!latePress && keys.has('Space')) || !!trigger,
  }
}
function trickReadout() {
  const session = run.tricks
  el('line').hidden = !session?.combo.count
  if (!session) return ''
  const { combo, pose, label } = session
  if (combo.count) {
    el('pending').textContent = '+' + Math.round(combo.pending).toLocaleString()
    el('lineLast').textContent =
      combo.last + (combo.factor < 1 ? ' · ' + combo.factor * 100 + '%' : '')
    el('progress').style.width = (100 * combo.idle) / bankDelay + '%'
    el('bankStatus').textContent =
      combo.count +
      ' IN LINE · ' +
      (combo.idle ? 'BANK IN ' + (bankDelay - combo.idle).toFixed(1) + 's' : 'UNBANKED')
  }
  if (label !== undefined) return label
  const degrees = spinPoints(pose.degrees).degrees
  return (pose.name === 'Spin' && degrees ? '' : pose.name) + (degrees ? ' ' + degrees + '°' : '')
}
// The headset panel mirrors the page HUD.
function headState(facing: number): HudState {
  const text = (id: string) => (el(id).hidden ? '' : (el(id).textContent ?? ''))
  const racing = !el('race').hidden
  const g = run.trial?.race.gates[run.trial.next]
  const line = el('line').hidden ? '' : text('lineLast') + '  ' + text('pending')
  return {
    score: run.score.toLocaleString(),
    trick: text('feedback'),
    line,
    raceTime: racing ? text('raceTime') : '',
    raceGoal: racing ? text('raceGoal') : '',
    raceLeft: racing ? text('raceLeft') : '',
    low: el('raceLeft').classList.contains('low'),
    arrow:
      racing && g && run.trial?.phase === 'running'
        ? Math.atan2(g.x - run.rider.x, run.rider.z - g.z) - facing
        : null,
    kicker: text('bannerKicker'),
    banner: el('banner').hidden ? '' : text('bannerText'),
  }
}
function readout() {
  const r = run.rider
  el('speed').firstElementChild!.textContent = String(Math.round(r.speed * 3.6)).padStart(2, '0')
  el('bar').style.setProperty('--v', Math.min(100, (r.speed / speedLimit) * 100) + '%')
  el('time').hidden = !run.timed
  el('time').textContent = Math.ceil(run.remaining) + 's'
  el('score').textContent = run.score.toLocaleString()
  el('count').textContent = String(run.collected.size)
  el('count').nextElementSibling!.textContent = '/ ' + tokens.length
  const trick = trickReadout()
  const recent = run.flash > 0 ? run.last : r.boost ? 'Boost!' : ''
  let msg = recent
  el('stance').hidden = !r.fakie
  if (run.original && trick) msg = trick
  else if (r.wallTime) msg = 'Wallplant'
  else if (r.box) msg = r.box.name
  else if (
    run.start === boxSpawn &&
    !r.air &&
    !r.rail &&
    r.z > 7.6 &&
    r.z < 11.4 &&
    r.speed > 9 &&
    Math.abs(r.x - boxSpawn.x) < 0.7 &&
    Math.cos(r.yaw) > 0.998
  )
    msg = 'Jump now'
  else if (r.inWind) msg = 'Updraft'
  else if (r.hanging) msg = 'Rim stall'
  else if (r.tipping) msg = 'Drop-in'
  else if (r.rail instanceof Cable) msg = run.linkedCables ? 'Cables linked!' : 'Cable ride'
  else if (r.rail && 'drive' in r.rail && r.rail.drive && r.railDirection > 0) msg = 'Launch rail'
  else if (trick) msg = trick
  else if (r.spine) msg = 'Spine transfer'
  else if (!run.tricks && r.rail)
    msg = 'coping' in r.rail && r.rail.coping ? 'Coping slide' : 'Boardslide'
  else if (!run.tricks && r.move) msg = r.move
  const charging = r.charge > 0 && !r.air
  el('feedback').hidden = !charging && !msg
  el('feedback').textContent = charging
    ? 'Pop ' + Math.round(r.charge * 100) + '%'
    : msg + (run.combo > 1 ? '  ×' + run.combo : '')
}
async function start() {
  const game = await World.create(el('world'), {
    xr: { sessionMode: SessionMode.ImmersiveVR, offer: 'none' },
    render: { fov: 66.67, near: 0.05, far: 240 },
    features: { locomotion: false, spatialUI: false },
  })
  if (import.meta.env.DEV && new URLSearchParams(location.search).has('lab')) {
    const { mountLab } = await import('./ride-lab.ts')
    lab = mountLab(
      () => run,
      (tape) => {
        unlock()
        const { original, tricks, timed } = tape
        const mode = original !== undefined ? 'original' : tricks ? 'tricks' : 'free'
        restart(timed ? 'trial' : mode, tape.start, original)
      },
    )
  }
  const { scene, camera, player, renderer } = game
  renderer.setPixelRatio(Math.min(1.6, devicePixelRatio))
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = T.PCFShadowMap
  renderer.shadowMap.autoUpdate = false
  renderer.shadowMap.needsUpdate = true
  const sky = backdrop(scene)
  // The Dockyard is only built when someone goes there.
  const parks: {
    pier?: ReturnType<typeof buildPier>
    dockyard?: ReturnType<typeof buildDockyard>
  } = {}
  const strung = new Map<Park, ReturnType<typeof drawCables>>()
  let shown: Park | undefined
  function showPark(park: Park) {
    if (shown === park) return
    shown = park
    if (park === 'pier') parks.pier ??= buildPier(scene)
    else parks.dockyard ??= buildDockyard(scene)
    if (!strung.has(park)) strung.set(park, drawCables(parks[park]!.root, run.cables))
    if (parks.pier) parks.pier.root.visible = park === 'pier'
    if (parks.dockyard) parks.dockyard.root.visible = park === 'dockyard'
    const reach = park === 'pier' ? [48, 58] : [74, 84]
    Object.assign(sky.light.shadow.camera, {
      left: -reach[0],
      right: reach[0],
      top: reach[1],
      bottom: -reach[1],
      far: park === 'pier' ? 120 : 160,
    })
    sky.light.position.set(-24, 38, -18).multiplyScalar(park === 'pier' ? 1 : 1.6)
    sky.light.shadow.normalBias = park === 'pier' ? 0.025 : 0.09
    sky.light.shadow.camera.updateProjectionMatrix()
    // The Dockyard is bigger, so the city stands further back.
    const away = park === 'pier' ? 1 : 1.7
    sky.city.scale.set(away, 1, away)
    renderer.shadowMap.needsUpdate = true
  }
  showPark(parkOf(run))
  const rails = railFeedback(scene)
  const online = connect(scene)
  const avatar = skater()
  game.createTransformEntity(avatar.root)
  const shadow = new T.Mesh(
    new T.CircleGeometry(1, 24),
    new T.MeshBasicMaterial({
      color: 0x201937,
      transparent: true,
      opacity: 0.32,
      depthWrite: false,
    }),
  )
  shadow.rotation.x = -Math.PI / 2
  scene.add(shadow)
  if (await navigator.xr?.isSessionSupported('immersive-vr').catch(() => false)) {
    el('vr').hidden = false
    el('vr').onclick = () => {
      restart(practiceMode(), run.start, undefined, parkOf(run), lastRace)
      game.launchXR()
    }
  }
  const eye = new T.Vector3(),
    facing = new T.Vector3()
  let followed: Run['rider'] | undefined
  const noChips = new Set(tokens.keys())
  // In the headset the HUD is a panel that follows the head.
  const headHud = vrHud()
  player.add(headHud.mesh)
  let headYaw = 0
  let chase = 0,
    high = 0,
    stand = 0,
    lastHud = -1
  class SkateSystem extends createSystem({}) {
    update(dt: number, time: number) {
      if (inVR !== renderer.xr.isPresenting) {
        release()
        followed = undefined
        inVR = renderer.xr.isPresenting
      }
      if (!inVR) {
        readGamepad()
        if (pad && !menu.open)
          look.drag(stickPixelsFor(pad.lookX, dt), stickPixelsFor(pad.lookY, dt))
      }
      flick.rest(performance.now())
      if (!menu.open) {
        elapsed += Math.min(dt, 0.1)
        if (inVR) camera.getWorldDirection(facing)
        const input = controls(game.session, Math.atan2(facing.x, -facing.z))
        const heldFlip = input.flip
        input.flip ||= flipTap
        while (elapsed >= step) {
          if (lab) lab.tick(input)
          else run.tick(input)
          pushTap = queued = input.jump = input.exitSlide = exitTap = flipTap = false
          input.flip = heldFlip
          elapsed -= step
        }
        if (run.finished) {
          best = Math.max(best, run.score)
          try {
            localStorage.setItem(bestKey(), String(best))
          } catch {}
          pause()
        }
      }
      const r = run.rider
      const park = parkOf(run)
      showPark(park)
      const heightAt = park === 'pier' ? pier.height : skyline
      const ground = contact(run.course, r.x, r.y, r.z, r.yaw)
      const pose: TrickPose | undefined = run.tricks?.pose ?? r.box?.pose(r.air, r.duration)
      rails(r)
      strung.get(park)!(run.cables)
      if (audio && r.rail && !scrape) scrape = grindSound(audio)
      const scraping =
        !lab?.frozen &&
        r.rail &&
        !(r.rail instanceof Cable) &&
        !muted &&
        !menu.open &&
        !document.hidden
      scrape?.(scraping ? r.speed : 0)
      // Flow adds wheel roll and landing, boost and revert cues. The pier
      // keeps its own grind sound.
      const cues = run.cues.list.splice(0)
      const rolling = run.flow || !!run.original
      if (rolling && !muted) for (const cue of cues) if (cue.kind !== 'catch') feel.cue(cue)
      feel.update(r, rolling && !muted && !menu.open && !document.hidden && !inVR, undefined, false)
      lab?.frame(!!scrape && !!scraping && r.speed > 0)
      const blend = lab?.classic ? r.settle(0.25) : r.railBlend,
        offset = r.railOffset
      stand += (Number(r.standing) - stand) * (1 - Math.exp(-12 * dt))
      const { pitch, yaw, roll } = r.attitude ?? r
      avatar.pose(
        r.x + offset.x * (1 - blend),
        r.y + offset.y * (1 - blend),
        r.z + offset.z * (1 - blend),
        yaw + offset.yaw * (1 - blend),
        r.lean,
        pose?.phase ?? r.air / (r.duration || 1),
        pose?.name ?? r.move ?? '',
        !!r.rail,
        r.wallTime ? 0.85 : pitch,
        r.wallTime ? 1 : Math.max(r.crouch, r.compression),
        roll,
        (pose?.degrees ||
          (r.air && !r.board && r.move !== 'Backside 360' ? (r.boardSpin * 180) / Math.PI : 0)) +
          (r.landingTwist * 180) / Math.PI +
          (r.fakie ? 180 : 0),
        blend,
        {
          turns: pose?.turns,
          somersault: pose?.somersault,
          side: pose?.side,
          shift: pose?.shift,
          stand,
        },
      )
      shadow.position.set(r.x, ground.y + 0.025, r.z)
      shadow.scale.set(0.39, 0.8, 1)
      shadow.rotation.set(ground.pitch, -r.yaw, ground.roll, 'YXZ')
      shadow.rotateX(-Math.PI / 2)
      avatar.root.visible = !inVR
      shadow.visible = !inVR && !r.wall
      if (inVR) {
        player.position.set(r.x, r.y, r.z)
        player.rotation.y = 0
      } else {
        player.position.set(0, 0, 0)
        player.rotation.y = 0
        const fov = 66.67 + Math.min(1, r.boost / 1.5) * 4
        if (Math.abs(camera.fov - fov) > 0.01) {
          camera.fov = fov
          camera.updateProjectionMatrix()
        }
        // A restart or recovery must not pan across the park. Keep a short
        // follow spring on rail bends and absorb the initial yaw snap.
        const tracking = run.started && followed === r
        // Free look also works while waiting at the start, but not across a restart.
        if (followed !== r) look.reset()
        followed = r
        const classic = lab?.originalCamera
        // Going up a curved wall and back down it, keep looking at the wall.
        // Swinging round with the board would put the camera behind it.
        const hold = tracking && (r.wall ? Math.cos(r.wall.phi) < -0.2 : !!r.board)
        const diff = hold ? 0 : r.yaw - chase
        const swing = Math.atan2(Math.sin(diff), Math.cos(diff))
        const rate = r.original && Math.abs(swing) > 2 ? 5 : !classic && (r.rail || r.air) ? 16 : 10
        chase = tracking ? chase + swing * (1 - Math.exp(-rate * dt)) : r.yaw
        viewYaw = chase
        const lookX = r.board ? Math.sin(chase) : Math.sin(r.yaw),
          lookZ = r.board ? -Math.cos(chase) : -Math.cos(r.yaw)
        high = tracking ? high + (r.y - high) * (1 - Math.exp((r.board ? -14 : -8) * dt)) : r.y
        const distance = (camera.aspect < 0.9 ? 5.1 : 4.4) + r.speed * 0.045
        const x = r.x - distance * Math.sin(chase),
          z = r.z + distance * Math.cos(chase)
        // Clear the lip even when it falls between the rider and the camera.
        let clearance = 0
        for (let n = 1; n <= 8; n++) {
          const f = n / 8
          const height = heightAt(r.x + (x - r.x) * f, r.z + (z - r.z) * f)
          clearance = Math.max(clearance, r.y + 1 + (height + 0.45 - r.y - 1) / f)
        }
        let y = Math.max(high + 2.35, heightAt(x, z) + 1.05, clearance)
        // Free look orbits the point the chase camera looks over.
        const pivot = { x: r.x, y: high + 1.05, z: r.z }
        const view = look.update(
          dt,
          orbitOf(x - pivot.x, y - pivot.y, z - pivot.z),
          !r.air && !r.rail && !r.wall,
          r.speed,
        )
        let [cx, cz] = [x, z]
        if (look.active) {
          const o = offsetOf(view.orbit)
          cx = pivot.x + o.x
          cz = pivot.z + o.z
          y = Math.max(pivot.y + o.y, heightAt(cx, cz) + 0.4)
        }
        // Shorten the chase arm when a deck or support separates it from the rider.
        const block = park === 'pier' ? bridge : dockSurfaces
        const arm = block.cameraFraction(r.x, r.y + 1, r.z, cx - r.x, y - r.y - 1, cz - r.z)
        camera.position.set(
          r.x + (cx - r.x) * arm,
          r.y + 1 + (y - r.y - 1) * arm,
          r.z + (cz - r.z) * arm,
        )
        const lead = classic ? 3 : 1.8
        const ahead = {
          x: r.x + lookX * lead + Math.sin(chase) * (3 - lead),
          z: r.z + lookZ * lead - Math.cos(chase) * (3 - lead),
        }
        camera.lookAt(
          ahead.x + (pivot.x - ahead.x) * view.focus,
          pivot.y,
          ahead.z + (pivot.z - ahead.z) * view.focus,
        )
      }
      if (inVR) headYaw = headHud.follow(camera, dt)
      else headHud.hide()
      if (time - lastHud > 0.05) {
        readout()
        follow(run.trial)
        if (bannerUntil && performance.now() > bannerUntil) banner('', '')
        if (inVR) headHud.show(headState(headYaw))
        lastHud = time
      }
      camera.getWorldPosition(eye)
      sky.follow(eye)
      if (park === 'pier') parks.pier!.update(time, run.original ? noChips : run.collected, eye)
      else parks.dockyard!.update(time, run.ball!, run.trial, run.cables)
      const posed = pose && r.fakie ? { ...pose, degrees: pose.degrees + 180 } : pose
      const status = park === 'pier' ? online(r, time, posed) : 'SOLO'
      if (el('network').textContent !== status) el('network').textContent = status
      el('loading').hidden = true
    }
  }
  game.registerSystem(SkateSystem)
}
start().catch((error) => {
  console.error(error)
  el('loading').textContent = 'Could not start Tideline. Check that WebGL 2 is enabled and reload.'
})
