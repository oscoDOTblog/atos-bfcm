import * as T from 'three'
import { Cable, type Rail } from '../rails.ts'
import type { Rider } from '../skate.ts'
import type { Cue, Track } from './simulation.ts'

// 3A.17 presentation for the playground. Effects run on the frame clock
// and read the rider only, so they never change the simulation.

const sparkCount = 96
const trailLength = 28

export function effects(scene: T.Scene) {
  // Sparks: a fixed pool of points with simple ballistic motion.
  const positions = new Float32Array(sparkCount * 3)
  const colors = new Float32Array(sparkCount * 3)
  const velocity = new Float32Array(sparkCount * 3)
  const life = new Float32Array(sparkCount)
  const sparkGeometry = new T.BufferGeometry()
  sparkGeometry.setAttribute('position', new T.BufferAttribute(positions, 3))
  sparkGeometry.setAttribute('color', new T.BufferAttribute(colors, 3))
  const sparks = new T.Points(
    sparkGeometry,
    new T.PointsMaterial({
      // Solid colours read better than additive glow on the pale plaza.
      size: 0.075,
      vertexColors: true,
    }),
  )
  sparks.frustumCulled = false
  let next = 0,
    owed = 0

  // Trails: two ribbons of recent wheel positions, faded by age.
  const trails = [-1, 1].map(() => {
    const geometry = new T.BufferGeometry()
    geometry.setAttribute('position', new T.BufferAttribute(new Float32Array(trailLength * 3), 3))
    geometry.setAttribute('color', new T.BufferAttribute(new Float32Array(trailLength * 4), 4))
    const line = new T.Line(
      geometry,
      new T.LineBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false }),
    )
    line.frustumCulled = false
    return line
  })
  const history: { x: number; y: number; z: number; yaw: number }[] = []

  // Landing pulse: a flat ring that expands and fades.
  const pulse = new T.Mesh(
    new T.RingGeometry(0.35, 0.45, 40),
    new T.MeshBasicMaterial({ color: 0xffffff, transparent: true, side: T.DoubleSide }),
  )
  pulse.rotation.x = -Math.PI / 2
  pulse.visible = false
  let pulseAge = 1
  scene.add(sparks, pulse, ...trails)

  return {
    cue(cue: Cue, r: Rider) {
      if (cue.kind === 'land' && (cue.clean || cue.impact > 0.4)) {
        pulseAge = 0
        pulse.position.set(r.x, r.y + 0.03, r.z)
        pulse.material.color.setHex(cue.clean ? 0xb9ff57 : 0xffffff)
      }
      if (cue.kind === 'catch') owed += 14
    },
    frame(r: Rider, track: Track, dt: number, reset: boolean) {
      // Steel throws bright sparks. A concrete ledge throws a few dull ones.
      const rail = r.rail
      const grinding = !!rail && !(rail instanceof Cable) && !r.tipping && r.speed > 1.5
      const concrete = !!rail && track.concrete.has(rail)
      if (grinding) owed += dt * r.speed * (concrete ? 3 : 14)
      const dx = Math.sin(r.yaw),
        dz = -Math.cos(r.yaw)
      while (grinding && owed >= 1) {
        owed -= 1
        const i = next
        next = (next + 1) % sparkCount
        const spread = Math.random() * 2 - 1
        positions.set([r.x - dx * 0.2, r.y + 0.04, r.z - dz * 0.2], i * 3)
        velocity.set(
          [
            -dx * r.speed * 0.35 + dz * spread * 1.6,
            1 + Math.random() * 2.4,
            -dz * r.speed * 0.35 - dx * spread * 1.6,
          ],
          i * 3,
        )
        life[i] = 0.25 + Math.random() * 0.3
        new T.Color(concrete ? 0x8d8578 : Math.random() < 0.5 ? 0xffb21f : 0xff5a1f).toArray(
          colors,
          i * 3,
        )
      }
      if (!grinding) owed = Math.min(owed, 14)
      for (let i = 0; i < sparkCount; i++) {
        if (life[i] <= 0) {
          positions[i * 3 + 1] = -100
          continue
        }
        life[i] -= dt
        velocity[i * 3 + 1] -= 14 * dt
        for (let k = 0; k < 3; k++) positions[i * 3 + k] += velocity[i * 3 + k] * dt
      }
      sparkGeometry.attributes.position.needsUpdate = true
      sparkGeometry.attributes.color.needsUpdate = true

      if (reset) history.length = 0
      if (dt > 0) {
        history.unshift({ x: r.x, y: r.y, z: r.z, yaw: r.yaw })
        if (history.length > trailLength) history.pop()
      }
      // Fade in above 9 m/s so ordinary rolling stays clean.
      const strength = Math.min(1, Math.max(0, (r.speed - 9) / 4))
      trails.forEach((line, side) => {
        line.visible = strength > 0 && history.length > 1
        if (!line.visible) return
        const p = line.geometry.attributes.position as T.BufferAttribute
        const c = line.geometry.attributes.color as T.BufferAttribute
        const offset = (side ? 1 : -1) * 0.14
        for (let i = 0; i < trailLength; i++) {
          const h = history[Math.min(i, history.length - 1)]
          p.setXYZ(i, h.x + Math.cos(h.yaw) * offset, h.y + 0.05, h.z + Math.sin(h.yaw) * offset)
          c.setXYZW(i, 0.75, 0.95, 1, strength * 0.7 * (1 - i / trailLength))
        }
        p.needsUpdate = c.needsUpdate = true
      })

      pulseAge += dt
      pulse.visible = pulseAge < 0.35
      if (pulse.visible) {
        pulse.scale.setScalar(1 + pulseAge * 6)
        pulse.material.opacity = 1 - pulseAge / 0.35
      }
    },
  }
}

// Every sound is synthesized. Nothing plays until the first key or tap.
export function sounds() {
  let ctx: AudioContext | undefined
  let master: GainNode | undefined
  let wheels: { filter: BiquadFilterNode; gain: GainNode } | undefined
  let grind: { filter: BiquadFilterNode; gain: GainNode } | undefined
  let enabled = true
  function loop(type: BiquadFilterType, q: number) {
    const c = ctx!
    const buffer = c.createBuffer(1, c.sampleRate, c.sampleRate)
    const data = buffer.getChannelData(0)
    // Brown-ish noise for wheels and grinds alike, shaped by the filter.
    let last = 0
    for (let i = 0; i < data.length; i++) {
      last = (last + 0.08 * (Math.random() * 2 - 1)) / 1.02
      data[i] = last * 4 + (Math.random() * 2 - 1) * 0.15
    }
    const source = c.createBufferSource()
    source.buffer = buffer
    source.loop = true
    const filter = c.createBiquadFilter()
    filter.type = type
    filter.Q.value = q
    const gain = c.createGain()
    gain.gain.value = 0
    source.connect(filter).connect(gain).connect(master!)
    source.start()
    return { filter, gain }
  }
  function tone(hz: number, to: number, length: number, volume: number, type: OscillatorType) {
    if (!ctx || !master) return
    const now = ctx.currentTime
    const osc = ctx.createOscillator(),
      gain = ctx.createGain()
    osc.type = type
    osc.frequency.setValueAtTime(hz, now)
    osc.frequency.exponentialRampToValueAtTime(to, now + length)
    gain.gain.setValueAtTime(volume, now)
    gain.gain.exponentialRampToValueAtTime(0.0001, now + length)
    osc.connect(gain).connect(master)
    osc.start(now)
    osc.stop(now + length + 0.02)
  }
  return {
    unlock() {
      if (!enabled || !window.AudioContext) return
      if (!ctx) {
        ctx = new AudioContext()
        master = ctx.createGain()
        master.gain.value = 0.9
        master.connect(ctx.destination)
        wheels = loop('lowpass', 0.7)
        grind = loop('bandpass', 4)
      }
      if (ctx.state === 'suspended') void ctx.resume()
    },
    set enabled(on: boolean) {
      enabled = on
      if (master && ctx) master.gain.setTargetAtTime(on ? 0.9 : 0, ctx.currentTime, 0.03)
      if (on) this.unlock()
    },
    get enabled() {
      return enabled
    },
    // Called every frame with the shown rider. Silent while paused. A host
    // with its own grind sound passes grinds = false.
    update(
      r: Rider,
      active: boolean,
      concrete: (rail: Rail) => boolean = () => false,
      grinds = true,
    ) {
      if (!ctx || !wheels || !grind) return
      const now = ctx.currentTime
      const rolling = active && !r.air && !r.rail && r.speed > 0.3
      wheels.filter.frequency.setTargetAtTime(180 + r.speed * 55, now, 0.05)
      wheels.gain.gain.setTargetAtTime(
        rolling ? Math.min(0.22, 0.03 + r.speed * 0.014) : 0,
        now,
        0.04,
      )
      const rail =
        grinds && active && r.rail && !(r.rail instanceof Cable) && r.speed > 0.5 ? r.rail : null
      const stone = !!rail && concrete(rail)
      grind.filter.type = stone ? 'lowpass' : 'bandpass'
      grind.filter.frequency.setTargetAtTime(
        stone ? 320 + r.speed * 35 : 700 + r.speed * 105,
        now,
        0.04,
      )
      grind.gain.gain.setTargetAtTime(
        rail ? Math.min(stone ? 0.3 : 0.16, r.speed * (stone ? 0.03 : 0.013)) : 0,
        now,
        0.025,
      )
    },
    cue(cue: Cue) {
      if (!ctx) return
      if (cue.kind === 'land') {
        tone(110, 38, 0.16, 0.12 + cue.impact * 0.45, 'sine')
        if (cue.clean) tone(1320, 1760, 0.09, 0.05, 'triangle')
      } else if (cue.kind === 'catch')
        tone(cue.concrete ? 260 : 1900, cue.concrete ? 180 : 1400, 0.08, 0.08, 'square')
      else if (cue.kind === 'boost') {
        tone(660, 990, 0.12, 0.07, 'triangle')
        setTimeout(() => tone(990, 1320, 0.14, 0.06, 'triangle'), 70)
      } else if (cue.kind === 'revert') tone(200, 150, 0.1, 0.05, 'sine')
    },
  }
}
