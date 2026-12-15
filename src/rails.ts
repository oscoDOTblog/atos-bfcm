import { clamp, gravity } from './motion.ts'
import type { Course } from './skate.ts'
import { floorAt, predict } from './terrain.ts'

type Point = { x: number; y: number; z: number }
export type Rail =
  | { x: number; start: number; end: number; y: number }
  | { points: Point[]; coping?: boolean }
interface Segment {
  a: Point
  b: Point
  ux: number
  uz: number
  grade: number
  span: number
  length: number
  start: number
}
type Path = { segments: Segment[]; length: number }
const paths = new WeakMap<Rail, Path>()

// Static paths. Horizontal projection is used for aiming, arc length for sliding.
export function pathOf(rail: Rail): Path {
  const cached = paths.get(rail)
  if (cached) return cached
  const points =
    'points' in rail
      ? rail.points
      : [rail.start, rail.end].map((z) => ({ x: rail.x, y: rail.y, z }))
  const path: Path = { segments: [], length: 0 }
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1],
      b = points[i]
    const dx = b.x - a.x,
      dz = b.z - a.z,
      dy = b.y - a.y
    const span = Math.hypot(dx, dz),
      length = Math.hypot(span, dy)
    if (span < 1e-6) throw new Error('Rail segments need horizontal travel')
    path.segments.push({
      a,
      b,
      ux: dx / span,
      uz: dz / span,
      grade: dy / span,
      span,
      length,
      start: path.length,
    })
    path.length += length
  }
  if (!path.segments.length) throw new Error('Rail needs two or more points')
  paths.set(rail, path)
  return path
}

function project(s: Segment, x: number, z: number) {
  return (x - s.a.x) * s.ux + (z - s.a.z) * s.uz
}
function sample(s: Segment, along: number) {
  return { x: s.a.x + s.ux * along, y: s.a.y + s.grade * along, z: s.a.z + s.uz * along }
}
export function atDistance(rail: Rail, distance: number, sign: number) {
  const path = pathOf(rail)
  const s =
    path.segments.find((s) => distance < s.start + s.length + (sign < 0 ? 1e-9 : -1e-9)) ??
    path.segments.at(-1)!
  return {
    ...sample(s, clamp((distance - s.start) / s.length) * s.span),
    yaw: Math.atan2(sign * s.ux, -sign * s.uz),
    pitch: Math.atan(sign * s.grade),
    remaining: sign > 0 ? s.start + s.length - distance : distance - s.start,
  }
}

export function nearestDistance(rail: Rail, x: number, z: number) {
  let best = Infinity,
    result = 0
  for (const s of pathOf(rail).segments) {
    const along = clamp(project(s, x, z), 0, s.span)
    const p = sample(s, along)
    const d = Math.hypot(x - p.x, z - p.z)
    if (d < best) {
      best = d
      result = s.start + (along / s.span) * s.length
    }
  }
  return result
}

export function entryAhead(track: Course, x: number, y: number, z: number, yaw: number) {
  const dx = Math.sin(yaw),
    dz = -Math.cos(yaw)
  return track.rails.some((rail) => {
    const { segments } = pathOf(rail)
    return [1, -1].some((sign) => {
      const s = sign > 0 ? segments[0] : segments.at(-1)!
      const p = sign > 0 ? s.a : s.b
      return (
        sign * (dx * s.ux + dz * s.uz) > 0.94 &&
        Math.abs(p.y - y) < 0.85 &&
        Math.abs(project(s, x, z) - (sign > 0 ? 0 : s.span)) < 0.28 &&
        Math.abs((x - p.x) * s.uz - (z - p.z) * s.ux) < 0.45
      )
    })
  })
}

export type Approach = {
  rail: Rail
  sign: number
  distance: number
  time: number
  vx: number
  vz: number
}

// Require usable runout across joins, including on the far side of a curve.
function clearRunout(track: Course, rail: Rail, distance: number, sign: number) {
  let from = atDistance(rail, distance, sign)
  let left = 1.5
  while (left > 1e-8) {
    const delta = Math.min(left, 0.25, from.remaining)
    if (delta < 1e-10) return false
    distance += sign * delta
    const to = atDistance(rail, distance, sign)
    if (
      to.y <= floorAt(track, to.x, to.z, to.y + 0.15) ||
      track.surfaces?.sweep(from.x, from.y, from.z, to.x - from.x, to.y - from.y, to.z - from.z)
    )
      return false
    left -= delta
    from = to
  }
  return true
}

// Intersect the ballistic arc with the rail's changing elevation. Correct only
// perpendicular velocity, so the projected crossing time stays the same.
export function planRail(
  track: Course,
  origin: Point,
  vx: number,
  vy: number,
  vz: number,
  ignored: Rail | null,
  earliest: number,
  target?: Rail,
) {
  const { x, y, z } = origin
  const speed = Math.hypot(vx, vz)
  let best: Approach | undefined
  let cost = Infinity
  for (const rail of track.rails) {
    if (rail === ignored || (target && rail !== target)) continue
    const path = pathOf(rail)
    for (const s of path.segments) {
      const along = vx * s.ux + vz * s.uz
      if (Math.abs(along) <= 3 || Math.abs(along) < speed * 0.8) continue
      const initial = project(s, x, z)
      const relative = vy - s.grade * along
      const disc = relative ** 2 + 2 * gravity * (y - s.a.y - s.grade * initial)
      if (disc < -1e-9) continue
      const time = (relative + Math.sqrt(Math.max(0, disc))) / gravity
      if (time <= 0 || time < earliest || time > 3) continue
      const u = initial + time * along
      if (u < 0 || u > s.span) continue
      const sign = Math.sign(along)
      const distance = s.start + (u / s.span) * s.length
      if ((sign > 0 ? path.length - distance : distance) < 1.5) continue
      const p = sample(s, u)
      const miss = (p.x - x - vx * time) * s.uz - (p.z - z - vz * time) * s.ux
      const change = miss / time
      const rank = Math.abs(change) + time
      if (Math.abs(miss) > 1 || Math.abs(change) > 5 || rank >= cost) continue
      const ax = vx + change * s.uz,
        az = vz - change * s.ux
      if (p.y <= floorAt(track, p.x, p.z, p.y + 0.15) || predict(track, x, y, z, ax, vy, az, time))
        continue
      if (!clearRunout(track, rail, distance, sign)) continue
      best = { rail, sign, distance, time, vx: ax, vz: az }
      cost = rank
    }
  }
  return best
}
