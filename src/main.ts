import { World, createSystem, SessionMode } from '@iwsdk/core'
import * as T from 'three'
import { step } from './skate.ts'
import { speedLimit } from './motion.ts'
import {
  bridgeSpawn,
  lineSpawn,
  wallSpawn,
  bowlSpawn,
  copingSpawn,
  pier,
  spawn,
  tokens,
} from './course.ts'
import { bridge } from './bridge.ts'
import { contact } from './terrain.ts'
import { Run } from './run.ts'
import { skater } from './avatar.ts'
import { buildPark } from './park.ts'
import { connect } from './peers.ts'

const el = (id: string) => document.getElementById(id)!
const menu = el('menu') as HTMLDialogElement
let run = new Run(),
  audio: AudioContext | undefined,
  muted = false
let queued = false,
  pushTap = false,
  vrPressed = false,
  elapsed = 0,
  best = 0
try {
  best = Number(localStorage.getItem('pier-best')) || 0
} catch {}
const keys = new Set<string>()
const unlock = () => {
  if (!muted && window.AudioContext) {
    audio ??= new AudioContext()
    if (audio.state === 'suspended') void audio.resume()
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
  run.rider.cancelJump()
  vrPressed = false
  keys.clear()
  queued = pushTap = false
  document.querySelectorAll('.pressed').forEach((b) => b.classList.remove('pressed'))
}
function restart(timed: boolean, start = spawn) {
  release()
  run = new Run(start)
  run.timed = timed
  run.sound = note
  elapsed = 0
  el('mode').textContent = timed ? 'SCORE ATTACK' : 'FREE SKATE'
  menu.close()
}
function pause() {
  release()
  el('resume').hidden = el('recover').hidden = run.finished
  el('title').textContent = run.finished ? 'Time’s up!' : 'Paused'
  el('result').textContent =
    run.score.toLocaleString() +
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
el('trial').onclick = () => restart(true)
el('free').onclick = () => restart(false)
el('bridge').onclick = () => restart(false, bridgeSpawn)
el('lines').onclick = () => restart(false, lineSpawn)
el('bowls').onclick = () => restart(false, bowlSpawn)
el('coping').onclick = () => restart(false, copingSpawn)
el('wall').onclick = () => restart(false, wallSpawn)
el('recover').onclick = () => {
  run.recover()
  menu.close()
}
el('sound').onclick = () => {
  muted = !muted
  el('sound').classList.toggle('off', muted)
  unlock()
  note(520)
}
function press(code: string) {
  if (menu.open) return
  unlock()
  if (code === 'Escape') pause()
  else if (code === 'Backspace') run.recover()
  else if (code === 'KeyR') restart(run.timed, run.start)
  else {
    // A quick tap can start and finish between two display frames.
    if (code === 'KeyW' || code === 'ArrowUp') pushTap = true
    keys.add(code)
  }
}
function lift(code: string) {
  if (keys.delete(code) && code === 'Space' && !menu.open) queued = true
}
window.addEventListener('keydown', (e) => {
  if (menu.open) return
  if (
    e.code === 'Backspace' ||
    e.code === 'Space' ||
    e.code === 'Escape' ||
    e.code.startsWith('Arrow')
  )
    e.preventDefault()
  if (!e.repeat) press(e.code)
})
window.addEventListener('keyup', (e) => lift(e.code))
for (const b of document.querySelectorAll<HTMLButtonElement>('[data-key]')) {
  b.onpointerdown = (e) => {
    b.setPointerCapture(e.pointerId)
    b.classList.add('pressed')
    press(b.dataset.key!)
  }
  b.onpointerup = () => lift(b.dataset.key!)
  b.onlostpointercapture = () => {
    if (b.dataset.key === 'Space' && keys.has('Space')) run.rider.cancelJump()
    keys.delete(b.dataset.key!)
    b.classList.remove('pressed')
  }
}
window.addEventListener('blur', release)
document.addEventListener('visibilitychange', () => {
  if (document.hidden && run.started && !menu.open && !inVR) pause()
})
let inVR = false
function controls(session?: XRSession, headYaw = 0) {
  const held = (a: string, b: string) => Number(keys.has(a) || keys.has(b))
  let turn = held('KeyD', 'ArrowRight') - held('KeyA', 'ArrowLeft')
  let push = (pushTap ? 1 : held('KeyW', 'ArrowUp')) - held('KeyS', 'ArrowDown')
  let trigger = false
  if (session)
    for (const source of session.inputSources) {
      const pad = source.gamepad
      if (!pad) continue
      if (source.handedness === 'left') {
        const [x, y] = pad.axes.slice(-2)
        const strength = Math.hypot(x, y)
        if (strength > 0.18) {
          const angle = headYaw + Math.atan2(x, -y) - run.rider.yaw
          turn = Math.atan2(Math.sin(angle), Math.cos(angle)) * 1.8
          push = Math.min(1, strength)
        } else push = -1
      }
      if (pad.buttons[0]?.pressed) trigger = true
    }
  if (session && !trigger && vrPressed) queued = true
  vrPressed = trigger
  return { turn, push, jump: queued, crouch: keys.has('Space') || trigger }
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
  const msg = r.wallTime
    ? 'Wallplant'
    : r.spine
      ? 'Spine transfer'
      : r.rail
        ? 'coping' in r.rail && r.rail.coping
          ? 'Coping slide'
          : 'Boardslide'
        : (r.move ?? (run.flash > 0 ? run.last : r.boost ? 'Boost!' : ''))
  const charging = r.charge > 0 && !r.air
  el('feedback').hidden = !charging && !msg
  el('feedback').textContent = charging
    ? 'Pop ' + Math.round(r.charge * 100) + '%'
    : msg + (run.combo > 1 ? '  ×' + run.combo : '')
}
async function start() {
  const world = await World.create(el('world'), {
    xr: { sessionMode: SessionMode.ImmersiveVR, offer: 'none' },
    render: { fov: 60, near: 0.05, far: 240 },
    features: { locomotion: false, spatialUI: false },
  })
  const { scene, camera, player, renderer } = world
  renderer.setPixelRatio(Math.min(1.6, devicePixelRatio))
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = T.PCFShadowMap
  renderer.shadowMap.autoUpdate = false
  renderer.shadowMap.needsUpdate = true
  const animate = buildPark(scene)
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
      restart(false)
      world.launchXR()
    }
  }
  const eye = new T.Vector3(),
    facing = new T.Vector3()
  let follow = 0,
    high = 0,
    lastHud = -1
  class SkateSystem extends createSystem({}) {
    update(dt: number, time: number) {
      inVR = renderer.xr.isPresenting
      if (!menu.open) {
        elapsed += Math.min(dt, 0.1)
        if (inVR) camera.getWorldDirection(facing)
        const input = controls(world.session, Math.atan2(facing.x, -facing.z))
        while (elapsed >= step) {
          run.tick(input)
          pushTap = queued = input.jump = false
          elapsed -= step
        }
        if (run.finished) {
          best = Math.max(best, run.score)
          try {
            localStorage.setItem('pier-best', String(best))
          } catch {}
          pause()
        }
      }
      const r = run.rider
      const dx = Math.sin(r.yaw),
        dz = -Math.cos(r.yaw)
      const ground = contact(pier, r.x, r.y, r.z, r.yaw)
      avatar.pose(
        r.x,
        r.y,
        r.z,
        r.yaw,
        r.lean,
        r.air / (r.duration || 1),
        r.move ?? '',
        !!r.rail,
        r.wallTime ? 0.85 : r.pitch,
        r.wallTime ? 1 : Math.max(r.crouch, r.compression),
        r.roll,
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
        const diff = r.yaw - follow
        follow = run.started
          ? follow + Math.atan2(Math.sin(diff), Math.cos(diff)) * (1 - Math.exp(-10 * dt))
          : r.yaw
        high = run.started ? high + (r.y - high) * (1 - Math.exp(-8 * dt)) : r.y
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
        camera.lookAt(r.x + dx * 3, high + 1.05, r.z + dz * 3)
        if (time - lastHud > 0.05) {
          readout()
          lastHud = time
        }
      }
      animate(time, run.collected, camera.getWorldPosition(eye))
      const status = online(r, time)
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
