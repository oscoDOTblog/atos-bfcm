import * as T from 'three'
import type { Rider } from './skate.ts'
import { Cable, atDistance, pathOf } from './rails.ts'

// One instanced draw for all spans. The simulation supplies the exact
// points used for grinding, including sag and any lateral deflection.
export function drawCables(scene: T.Object3D, templates: Cable[]) {
  const count = templates.reduce((n, c) => n + c.points.length - 1, 0)
  const links = new T.InstancedMesh(
    new T.CylinderGeometry(0.074, 0.074, 1, 8),
    new T.MeshStandardMaterial({ flatShading: true }),
    count,
  )
  links.instanceMatrix.setUsage(T.DynamicDrawUsage)
  links.frustumCulled = false
  const up = new T.Vector3(0, 1, 0),
    delta = new T.Vector3(),
    node = new T.Object3D()
  for (let i = 0; i < count; i++)
    links.setColorAt(i, new T.Color(i % 4 === 0 ? 0xfff2cc : 0xff632d))
  scene.add(links)
  return (cables: Cable[]) => {
    let index = 0
    for (const { points } of cables) {
      for (let i = 1; i < points.length; i++) {
        const a = points[i - 1],
          b = points[i]
        node.position.set((a.x + b.x) * 0.5, (a.y + b.y) * 0.5, (a.z + b.z) * 0.5)
        delta.set(b.x - a.x, b.y - a.y, b.z - a.z)
        node.scale.y = delta.length() + 0.01
        node.quaternion.setFromUnitVectors(up, delta.normalize())
        node.updateMatrix()
        links.setMatrixAt(index++, node.matrix)
      }
    }
    links.instanceMatrix.needsUpdate = true
  }
}

// A single marker and a fixed pool of short streaks. No timers or per-hit
// objects. The simulation clock freezes both effects while paused.
export function railFeedback(scene: T.Scene) {
  const marker = new T.Mesh(
    new T.TorusGeometry(0.27, 0.035, 6, 24),
    new T.MeshBasicMaterial({ color: 0x43fff2 }),
  )
  const positions = new T.BufferAttribute(new Float32Array(24 * 6), 3)
  const sparks = new T.LineSegments(
    new T.BufferGeometry().setAttribute('position', positions),
    new T.LineBasicMaterial({ color: 0xffec8a }),
  )
  sparks.frustumCulled = false
  scene.add(marker, sparks)
  return (r: Rider) => {
    const target = r.railTarget
    const confirmed = !!r.rail && r.railAge < 0.1
    marker.visible = !!target || confirmed
    if (target) {
      marker.material.color.setHex(0x43fff2)
      const p = atDistance(target.rail, target.distance, target.sign)
      marker.position.set(p.x, p.y, p.z)
      marker.rotation.set(p.pitch, -p.yaw, 0, 'YXZ')
      marker.scale.setScalar(0.7 + Math.min(0.65, target.time))
    } else if (confirmed) {
      marker.material.color.setHex(0xffec8a)
      marker.position.set(r.x, r.y + 0.075, r.z)
      marker.rotation.set(Math.PI / 2 + r.pitch, -r.yaw, 0, 'YXZ')
      marker.scale.setScalar(1.15 * (1 - r.railAge / 0.1))
    }
    sparks.visible = !!r.rail && !(r.rail instanceof Cable) && !r.tipping && r.speed > 1
    if (!sparks.visible || !r.rail) return
    const path = pathOf(r.rail)
    const sign = r.railDirection
    for (let i = 0; i < 24; i++) {
      const age = (r.railAge + (0.19 * i) / 24) % 0.19
      const back = Math.min(age, r.railAge) * r.speed
      const p = atDistance(
        r.rail,
        Math.max(0, Math.min(path.length, r.railDistance - sign * back)),
        sign,
      )
      const side = (i % 2 ? 1 : -1) * (0.8 + (i % 5) * 0.4)
      const rise = 1.3 + (i % 7) * 0.28
      const length = i < 9 || r.railAge < 0.16 ? 0.02 : 0
      for (let j = 0; j < 2; j++) {
        const t = age + j * length
        positions.setXYZ(
          2 * i + j,
          p.x + Math.cos(p.yaw) * side * t,
          p.y + 0.1 + rise * t - 11 * t * t,
          p.z + Math.sin(p.yaw) * side * t,
        )
      }
    }
    positions.needsUpdate = true
  }
}

// Metallic attack plus filtered noise whose pitch follows riding speed.
export function grindSound(ctx: AudioContext) {
  const buffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate)
  const data = buffer.getChannelData(0)
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1
  const filter = ctx.createBiquadFilter(),
    volume = ctx.createGain()
  filter.type = 'bandpass'
  filter.Q.value = 3
  volume.gain.value = 0
  filter.connect(volume).connect(ctx.destination)
  let source: AudioBufferSourceNode | undefined
  return (speed: number) => {
    const now = ctx.currentTime
    if (speed <= 0) {
      if (source) {
        volume.gain.cancelScheduledValues(now)
        volume.gain.setTargetAtTime(0, now, 0.009)
        source.stop(now + 0.05)
        source = undefined
      }
      return
    }
    if (!source) {
      source = ctx.createBufferSource()
      source.buffer = buffer
      source.loop = true
      source.connect(filter)
      source.start()
      volume.gain.cancelScheduledValues(now)
      volume.gain.setValueAtTime(0.28, now)
    }
    filter.frequency.setTargetAtTime(700 + speed * 105, now, 0.04)
    volume.gain.setTargetAtTime(Math.min(0.08, speed * 0.006), now, 0.03)
  }
}
