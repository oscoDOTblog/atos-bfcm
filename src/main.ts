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
import { contact } from './terrain.ts'
import { bankDelay, spinPoints, type TrickPose } from './tricks.ts'
import { easeSteer } from './original.ts'
import { Run } from './run.ts'
import { skater } from './avatar.ts'
import { buildPark } from './park.ts'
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
let run = new Run(spawn, false, flow, new URLSearchParams(location.search).has('original')),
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
  flowLabel()
}
function restart(mode: Mode, start = spawn, seed?: number) {
  release()
  run = new Run(start, mode === 'tricks', flow, mode === 'original', seed)
  run.timed = mode === 'trial'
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
function press(code: string) {
  if (menu.open) return
  unlock()
  if (code === 'Escape') pause()
  else if (code === 'Backspace') {
    release()
    run.recover()
  } else if (code === 'Enter' && run.rider.box?.state === 'slide') exitTap = true
  else if (code === 'KeyR') restart(currentMode(), run.start)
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
let inVR = false
let keySteer = 0,
  steeredAt = 0
function controls(session?: XRSession, headYaw = 0) {
  const held = (a: string, b: string) => Number(keys.has(a) || keys.has(b))
  let turn = held('KeyD', 'ArrowRight') - held('KeyA', 'ArrowLeft')
  if (run.original) {
    const now = performance.now() / 1000
    turn = keySteer = easeSteer(keySteer, turn, now - steeredAt)
    steeredAt = now
  }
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
  const world = await World.create(el('world'), {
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
  const { scene, camera, player, renderer } = world
  renderer.setPixelRatio(Math.min(1.6, devicePixelRatio))
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = T.PCFShadowMap
  renderer.shadowMap.autoUpdate = false
  renderer.shadowMap.needsUpdate = true
  const animate = buildPark(scene)
  const rails = railFeedback(scene)
  const cables = drawCables(scene, run.cables)
  const online = connect(scene)
  const avatar = skater()
  world.createTransformEntity(avatar.root)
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
      restart(practiceMode(), run.start)
      world.launchXR()
    }
  }
  const eye = new T.Vector3(),
    facing = new T.Vector3()
  let followed: Run['rider'] | undefined
  const noChips = new Set(tokens.keys())
  let follow = 0,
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
      if (!menu.open) {
        elapsed += Math.min(dt, 0.1)
        if (inVR) camera.getWorldDirection(facing)
        const input = controls(world.session, Math.atan2(facing.x, -facing.z))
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
      const dx = Math.sin(r.yaw),
        dz = -Math.cos(r.yaw)
      const ground = contact(pier, r.x, r.y, r.z, r.yaw)
      const pose: TrickPose | undefined = run.tricks?.pose ?? r.box?.pose(r.air, r.duration)
      rails(r)
      cables(run.cables)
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
      avatar.pose(
        r.x + offset.x * (1 - blend),
        r.y + offset.y * (1 - blend),
        r.z + offset.z * (1 - blend),
        r.yaw + offset.yaw * (1 - blend),
        r.lean,
        pose?.phase ?? r.air / (r.duration || 1),
        pose?.name ?? r.move ?? '',
        !!r.rail,
        r.wallTime ? 0.85 : r.pitch,
        r.wallTime ? 1 : Math.max(r.crouch, r.compression),
        r.roll,
        (pose?.degrees ||
          (r.air && r.move !== 'Backside 360' ? (r.boardSpin * 180) / Math.PI : 0)) +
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
      avatar.root.visible = shadow.visible = !inVR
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
        followed = r
        const classic = lab?.originalCamera
        const rate = !classic && (r.rail || r.air) ? 16 : 10
        const diff = r.yaw - follow
        follow = tracking
          ? follow + Math.atan2(Math.sin(diff), Math.cos(diff)) * (1 - Math.exp(-rate * dt))
          : r.yaw
        high = tracking ? high + (r.y - high) * (1 - Math.exp(-8 * dt)) : r.y
        const distance = (camera.aspect < 0.9 ? 5.1 : 4.4) + r.speed * 0.045
        const x = r.x - distance * Math.sin(follow),
          z = r.z + distance * Math.cos(follow)
        // Clear the lip even when it falls between the rider and the camera.
        let clearance = 0
        for (let n = 1; n <= 8; n++) {
          const f = n / 8
          const height = pier.height(r.x + (x - r.x) * f, r.z + (z - r.z) * f)
          clearance = Math.max(clearance, r.y + 1 + (height + 0.45 - r.y - 1) / f)
        }
        // Shorten the chase arm when a deck or support separates it from the rider.
        const y = Math.max(high + 2.35, pier.height(x, z) + 1.05, clearance)
        const arm = bridge.cameraFraction(r.x, r.y + 1, r.z, x - r.x, y - r.y - 1, z - r.z)
        camera.position.set(
          r.x + (x - r.x) * arm,
          r.y + 1 + (y - r.y - 1) * arm,
          r.z + (z - r.z) * arm,
        )
        const lead = classic ? 3 : 1.8
        camera.lookAt(
          r.x + dx * lead + Math.sin(follow) * (3 - lead),
          high + 1.05,
          r.z + dz * lead - Math.cos(follow) * (3 - lead),
        )
        if (time - lastHud > 0.05) {
          readout()
          lastHud = time
        }
      }
      animate(time, run.original ? noChips : run.collected, camera.getWorldPosition(eye))
      const shown = pose && r.fakie ? { ...pose, degrees: pose.degrees + 180 } : pose
      const status = online(r, time, shown)
      if (el('network').textContent !== status) el('network').textContent = status
      el('loading').hidden = true
    }
  }
  world.registerSystem(SkateSystem)
}
start().catch((error) => {
  console.error(error)
  el('loading').textContent = 'Could not start Tideline. Check that WebGL 2 is enabled and reload.'
})
