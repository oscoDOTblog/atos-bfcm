import type { Course } from './skate.ts'
import { clamp, gravity } from './motion.ts'
import { wallHit, type Wall } from './vert.ts'

export interface Hit {
  fraction: number
  nx: number
  ny: number
  nz: number
}

// World-space queries, with Y measured at the board. The base height field
// stays available below the mesh, including under an elevated deck.
export interface Surfaces {
  floor(x: number, z: number, ceiling: number): number | undefined
  sweep(x: number, y: number, z: number, dx: number, dy: number, dz: number): Hit | undefined
}

export function floorAt(track: Course, x: number, z: number, ceiling: number) {
  const base = track.height(x, z)
  const mesh = track.surfaces?.floor(x, z, ceiling)
  return mesh === undefined ? base : Math.max(mesh, base)
}

// The center determines support. Corner normals can smooth a seam, but a
// wheel hanging off a ledge must never average in the road several metres below.
export function contact(track: Course, x: number, y: number, z: number, yaw: number) {
  const fx = Math.sin(yaw),
    fz = -Math.cos(yaw)
  const center = floorAt(track, x, z, y + 0.15)
  let nx = 0,
    ny = 0,
    nz = 0
  function probe(px: number, pz: number, weight: number) {
    const h = floorAt(track, px, pz, center + 0.6)
    if (Math.abs(h - center) > 0.6) return
    const sample = (u: number, v: number) => {
      const height = floorAt(track, u, v, h + 0.2)
      return Math.abs(height - h) <= 0.2 ? height : h
    }
    const sx = (sample(px + 0.06, pz) - sample(px - 0.06, pz)) / 0.12
    const sz = (sample(px, pz + 0.06) - sample(px, pz - 0.06)) / 0.12
    const scale = weight / Math.hypot(sx, 1, sz)
    nx -= sx * scale
    ny += scale
    nz -= sz * scale
  }
  probe(x, z, 2)
  for (const front of [-0.25, 0.25]) {
    for (const side of [-0.12, 0.12]) {
      probe(x + front * fx - side * fz, z + front * fz + side * fx, 1)
    }
  }
  const forward = -(nx * fx + nz * fz)
  return {
    y: center,
    pitch: Math.atan2(forward, ny),
    roll: Math.atan2(nx * fz - nz * fx, Math.hypot(ny, forward)),
  }
}

export const slopeGravity = 13.734

export function rollSpeed(
  speed: number,
  rise: number,
  pitch: number,
  nextPitch: number,
  lean: number,
  weight = 1,
) {
  const energy = Math.max(0, speed * speed - 2 * slopeGravity * weight * rise)
  const descent = Math.min(0, pitch)
  const bend = Math.max(0, Math.min(0, nextPitch) - descent)
  const pump = 0.55 * bend * clamp(1 - 2 * Math.abs(lean)) * clamp((11.25 - speed) / 3.75)
  return Math.sqrt(energy) * (1 + pump)
}

export interface Landing {
  time: number
  x: number
  y: number
  z: number
  blocked: boolean
  // Where it meets a curved wall.
  on?: { wall: Wall; s: number; t: number }
}

// Use the same capsule for the approach and actual movement. Bracket the
// foot crossing separately so a ramp never acts like a vertical wall.
export function predict(
  track: Course,
  x: number,
  y: number,
  z: number,
  vx: number,
  vy: number,
  vz: number,
  end = 3,
  g = gravity,
  // Air off a curved wall starts against its deck, so it only looks for floors.
  solid = true,
): Landing | undefined {
  let prev = 0,
    lastY = y
  while (prev < end) {
    const t = Math.min(end, prev + 0.04)
    const px = x + vx * t,
      pz = z + vz * t,
      py = y + (vy - 0.5 * g * t) * t
    const curve =
      track.walls &&
      wallHit(
        track.walls,
        { x: x + vx * prev, y: lastY, z: z + vz * prev },
        { x: px, y: py, z: pz },
      )
    if (curve) {
      const p = curve.wall.point(curve.s, curve.t)
      return { time: prev + curve.fraction * (t - prev), ...p, blocked: false, on: curve }
    }
    const hit =
      solid &&
      track.surfaces?.sweep(
        x + vx * prev,
        lastY,
        z + vz * prev,
        vx * (t - prev),
        py - lastY,
        vz * (t - prev),
      )
    if (hit) {
      const time = prev + hit.fraction * (t - prev)
      return {
        time,
        x: x + vx * time,
        y: lastY + hit.fraction * (py - lastY),
        z: z + vz * time,
        blocked: true,
      }
    }
    const ground = floorAt(track, px, pz, Math.max(lastY, py) + 0.15)
    if (py <= ground) {
      let lo = prev,
        hi = t
      for (let i = 0; i < 6; i++) {
        const m = (lo + hi) / 2
        if (
          y + (vy - 0.5 * g * m) * m <=
          floorAt(track, x + vx * m, z + vz * m, Math.max(lastY, py) + 0.15)
        )
          hi = m
        else lo = m
      }
      const u = x + vx * hi,
        v = z + vz * hi
      return {
        time: hi,
        x: u,
        y: floorAt(track, u, v, Math.max(lastY, py) + 0.15),
        z: v,
        blocked: false,
      }
    }
    prev = t
    lastY = py
  }
}
