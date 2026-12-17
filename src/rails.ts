import { clamp, gravity } from './motion.ts'
import type { Course } from './skate.ts'
import { floorAt, predict } from './terrain.ts'
import type { Wall } from './vert.ts'

type Point = { x: number; y: number; z: number }
export type Rail =
  | { x: number; start: number; end: number; y: number }
  | {
      name?: string
      points: Point[]
      coping?: boolean
      // Curved walls that share this lip.
      walls?: Wall[]
      drive?: { from: number; speed: number; acceleration: number }
    }
  | Cable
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

// Each session owns its cable state. Keep the Rail identity stable while
// replacing the path cache so aiming, contact and drawing see one curve.
export class Cable {
  readonly points: Point[]
  readonly acrossX: number
  readonly acrossZ: number
  offset = 0
  velocity = 0
  readonly a: Point
  readonly b: Point
  readonly sag: number
  readonly pace: number
  constructor(a: Point, b: Point, sag: number, pace: number) {
    this.a = a
    this.b = b
    this.sag = sag
    this.pace = pace
    const length = Math.hypot(b.x - a.x, b.z - a.z)
    if (!length) throw new Error('Cable anchors need horizontal separation')
    this.acrossX = (a.z - b.z) / length
    this.acrossZ = (b.x - a.x) / length
    this.points = Array.from({ length: 17 }, () => ({ ...a }))
    this.reshape()
  }
  private reshape() {
    const { a, b, points } = this
    for (let i = 0; i < points.length; i++) {
      const t = i / (points.length - 1)
      const bend = 4 * t * (1 - t)
      const p = points[i]
      p.x = a.x + (b.x - a.x) * t + this.acrossX * this.offset * bend
      p.z = a.z + (b.z - a.z) * t + this.acrossZ * this.offset * bend
      p.y = a.y + (b.y - a.y) * t - this.sag * bend
    }
    paths.delete(this)
  }
  kick(x: number, z: number, vx: number, vz: number, arrival: boolean) {
    const dx = this.b.x - this.a.x,
      dz = this.b.z - this.a.z
    const t = clamp(((x - this.a.x) * dx + (z - this.a.z) * dz) / (dx * dx + dz * dz))
    const lateral = vx * this.acrossX + vz * this.acrossZ
    const side = (x - this.a.x) * this.acrossX + (z - this.a.z) * this.acrossZ
    const dir = Math.abs(lateral) >= 0.5 ? Math.sign(lateral) : side < -0.05 ? 1 : -1
    const impulse = arrival ? dir * Math.max(2, Math.abs(lateral)) : -lateral
    // Bound the oscillator's energy, including repeated hops near midspan.
    const limit = 2 * Math.PI * Math.sqrt(Math.max(0, 0.64 ** 2 - this.offset ** 2))
    this.velocity = clamp(this.velocity + 8 * t * (1 - t) * impulse, -limit, limit)
  }
  // Only the final approach to a moving cable needs a prediction. Advance
  // a private copy so the live oscillator, anchors and cached path stay intact.
  forecast(seconds: number, dt: number) {
    if (!(dt > 0) || !Number.isFinite(seconds / dt)) throw new RangeError('Invalid cable forecast')
    if (!this.velocity && !this.offset) return this
    const next = new Cable(this.a, this.b, this.sag, this.pace)
    next.velocity = this.velocity
    next.offset = this.offset
    for (let i = 0; i < Math.ceil(seconds / dt - 1e-9); i++) next.integrate(dt)
    next.reshape()
    return next
  }
  private integrate(dt: number) {
    if (!this.velocity && !this.offset) return
    const omega = 2 * Math.PI
    this.velocity -= (omega * omega * this.offset + 0.1 * omega * this.velocity) * dt
    this.offset = clamp(this.offset + this.velocity * dt, -0.64, 0.64)
    if (Math.abs(this.velocity) + Math.abs(this.offset) < 1e-5) this.velocity = this.offset = 0
  }
  advance(dt: number) {
    if (!this.velocity && !this.offset) return
    this.integrate(dt)
    this.reshape()
  }
}

// Horizontal projection is used for aiming, arc length for sliding.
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
        sign * (dx * s.ux + dz * s.uz) > Math.cos((35 * Math.PI) / 180) &&
        p.y - y > 0.2 &&
        p.y - y < 0.85 &&
        Math.abs(project(s, x, z) - (sign > 0 ? 0 : s.span)) < 0.28 &&
        Math.abs((x - p.x) * s.uz - (z - p.z) * s.ux) <= 1
      )
    })
  })
}

export type Approach = {
  rail: Rail
  sign: number
  distance: number
  time: number
  vy: number
  vx: number
  vz: number
  // Uncorrected landing offset, positive to the right of travel along the rail.
  miss: number
}

// Require usable runout across joins, including on the far side of a curve.
function clearRunout(track: Course, rail: Rail, distance: number, sign: number, length = 1.5) {
  let from = atDistance(rail, distance, sign)
  let left = length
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

// At a junction, prefer the line that preserves travel. Measure lateral
// drift over the next 25 cm. Never expand the capture radius.
function turnCost(alignment: number) {
  return 0.25 * Math.sqrt(Math.max(0, 1 - alignment * alignment))
}

// Intersect the ballistic arc with the rail's changing elevation. Correct only
// perpendicular velocity, so the projected crossing time stays the same.
export function planRail(
  track: Course,
  origin: Point & { g?: number },
  vx: number,
  vy: number,
  vz: number,
  ignored: Rail | null,
  earliest: number,
  target?: Rail,
  lift = false,
  spin = 0,
  spinRate = 0,
  forecast?: Cable,
  reach = 1,
) {
  const { x, y, z, g = gravity } = origin
  const speed = Math.hypot(vx, vz)
  if (speed < 1) return
  let best: Approach | undefined
  let cost = Infinity
  for (const rail of track.rails) {
    if (rail === ignored || (target && rail !== target)) continue
    const geometry = rail === target && forecast ? forecast : rail
    const path = pathOf(geometry)
    for (const s of path.segments) {
      const along = vx * s.ux + vz * s.uz
      if (Math.abs(along) < 0.01) continue
      const initial = project(s, x, z)
      // Solve the minimum takeoff speed for 30 cm of clearance in
      // the moving frame of the incline. Never add lift during flight.
      const rise = s.grade * along
      const height = s.a.y + s.grade * initial - y
      const apex = Math.max(0, vy - rise) ** 2 / (2 * g) - height
      let launch = vy
      if (lift && vy > 0 && apex < 0.3 && height > 0 && !('coping' in rail && rail.coping)) {
        if (0.1 - apex > 0.6 + (Math.max(0, rise) * vy) / g) continue
        launch = Math.max(vy, rise + Math.sqrt(2 * g * (height + 0.3)))
      }
      const relative = launch - rise
      const disc = relative ** 2 - 2 * g * height
      if (disc < -1e-9) continue
      const time = (relative + Math.sqrt(Math.max(0, disc))) / g
      if (time <= 0 || time < earliest || time > 2.5) continue
      const u = initial + time * along
      if (u < 0 || u > s.span) continue
      const sign = Math.sign(along)
      const distance = s.start + (u / s.span) * s.length
      if ((sign > 0 ? path.length - distance : distance) < 1.5) continue
      const p = sample(s, u)
      const miss = (p.x - x - vx * time) * s.uz - (p.z - z - vz * time) * s.ux
      const change = Math.abs(miss) <= 0.005 ? 0 : miss / time
      // At the late recheck, project the spinning deck to the contact time.
      const rotation = spin + spinRate * time
      const across =
        ((vx * s.uz - vz * s.ux) * Math.cos(rotation) - along * Math.sin(rotation)) / speed
      const correction = Math.hypot(change, Math.max(0, launch - vy - Math.max(0, rise)))
      const gap = boardMiss(miss, across)
      const rank = gap + turnCost(along / speed) + Math.abs(miss) * 0.01 + time * 0.001
      if (gap > reach || correction > 5 || rank >= cost) continue
      const ax = vx + change * s.uz,
        az = vz - change * s.ux
      if (
        p.y <= floorAt(track, p.x, p.z, p.y + 0.15) ||
        predict(track, x, y, z, ax, launch, az, time, g)
      )
        continue
      if (!clearRunout(track, geometry, distance, sign)) continue
      best = { rail, sign, distance, time, vx: ax, vz: az, vy: launch, miss: sign * miss }
      cost = rank
    }
  }
  return best
}

// Closest distance from a 0.8 m deck to the line, projected across it.
// A sideways board can make contact with a tip before its center arrives.
export function boardMiss(offset: number, across: number) {
  return Math.max(0, Math.abs(offset) - 0.4 * Math.abs(across))
}

export type CatchKind = 'air' | 'touchdown' | 'grace' | 'roll' | 'coping'
export type RailContact = { rail: Rail; distance: number; sign: number; kind: CatchKind }
type Probe = Point & { speed: number; yaw: number; vy: number }

// A prediction can help the rider get there. This query independently
// verifies actual contact, even when there was no viable plan at takeoff.
export function findContact(
  track: Course,
  r: Probe,
  kind: CatchKind,
  ignored: Rail | null,
  boardYaw = r.yaw,
  only?: Rail,
) {
  const riding = kind === 'roll' || kind === 'coping'
  if (r.speed < (riding ? 4.5 : 1)) return
  let best: RailContact | undefined
  let nearest = Infinity
  const dx = Math.sin(r.yaw),
    dz = -Math.cos(r.yaw)
  const noseX = Math.sin(boardYaw),
    noseZ = -Math.cos(boardYaw)
  for (const rail of track.rails) {
    if (rail === ignored || (only && rail !== only)) continue
    const coping = 'coping' in rail && rail.coping
    if (riding && (kind === 'coping') !== !!coping) continue
    const path = pathOf(rail)
    for (const s of path.segments) {
      const offset = (r.x - s.a.x) * s.uz - (r.z - s.a.z) * s.ux
      if (Math.abs(offset) > 0.75) continue
      const along = project(s, r.x, r.z)
      const u = clamp(along, 0, s.span)
      const overhang = Math.abs(u - along)
      if (overhang > 0.35) continue
      const side = Math.hypot(offset, overhang)
      const vertical = r.y - (s.a.y + u * s.grade)
      const tangent = dx * s.ux + dz * s.uz
      const sign = tangent < 0 ? -1 : 1
      const distance = s.start + (u / s.span) * s.length
      const separation = Math.hypot(side, vertical)
      const rank = separation + turnCost(tangent)
      if (rank >= nearest) continue
      if (riding) {
        if (Math.abs(tangent) < Math.cos((35 * Math.PI) / 180)) continue
        if (coping) {
          if (separation > 0.3 || Math.abs(tangent) * r.speed < 4.5 || Math.abs(s.grade) > 0.5774)
            continue
        } else if (
          side > 0.2 ||
          Math.abs(vertical) > 0.1 ||
          (sign > 0 ? distance : path.length - distance) < 0.3 ||
          s.grade * sign < -0.7
        )
          continue
      } else if (kind === 'grace') {
        if (side > 0.3 || vertical < -0.25 || vertical > 0.2) continue
      } else {
        if (
          r.vy - tangent * r.speed * s.grade > 0.3 ||
          vertical < -0.25 ||
          vertical > (kind === 'air' ? 0.1 : 0.4)
        )
          continue
        if (coping && side > 0.2) continue
        if (boardMiss(offset, noseX * s.uz - noseZ * s.ux) > 0.35) continue
      }
      const p = sample(s, u)
      if (
        kind === 'grace' &&
        [-1, 1].some(
          (d) => floorAt(track, p.x + s.uz * d * 0.4, p.z - s.ux * d * 0.4, p.y + 0.5) > p.y - 0.15,
        )
      )
        continue
      if (
        !visibleContact(track, r, p) ||
        !clearRunout(track, rail, distance, sign, riding ? 1 : 1.5)
      )
        continue
      best = { rail, distance, sign, kind }
      nearest = rank
    }
  }
  return best
}

export function visibleContact(track: Course, from: Point, to: Point) {
  const dx = to.x - from.x,
    dy = to.y - from.y,
    dz = to.z - from.z
  if (track.surfaces?.sweep(from.x, from.y, from.z, dx, dy, dz)) return false
  // A short sideways snap still must not cross a bank or enter a floor.
  const slices = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 0.08))
  for (let i = 1; i <= slices; i++) {
    const t = i / slices,
      y = from.y + dy * t
    if (floorAt(track, from.x + dx * t, from.z + dz * t, y + 0.15) >= y) return false
  }
  return true
}

export const railGravity = 9.81
export type Hop = { rail: Rail; speed: number; height: number; charge: number }

export function entrySpeed(
  r: Probe,
  pose: { yaw: number; pitch: number; y: number },
  riseSpeed: number,
  hop?: Hop,
) {
  const horizontal = Math.cos(pose.pitch)
  const along = r.speed * Math.cos(r.yaw - pose.yaw) * horizontal + r.vy * Math.sin(pose.pitch)
  const projected = Math.abs(along)
  const base = (projected + Math.max(projected, r.speed)) / 2
  // Only credit a net drop. A level ollie cannot create free fall energy.
  const drop =
    (Math.max(0, Math.min(0, r.vy) ** 2 - riseSpeed ** 2) * horizontal ** 2 * railGravity) / gravity
  let speed = Math.sqrt(base ** 2 + drop)
  if (hop) {
    if (pose.y > hop.height + 0.01) speed = Math.max(speed, hop.speed)
    if (speed < 12)
      speed = Math.min(12, Math.sqrt(speed ** 2 + 2 * railGravity * 0.35 * (1 + hop.charge)))
  }
  return speed
}

// A rim has a downhill side. Measure it in the rider's local frame, so
// reversing along the very same path reverses the drop-in control.
export function lipFace(track: Course, foot: Point & { yaw: number }) {
  const dx = Math.cos(foot.yaw),
    dz = Math.sin(foot.yaw)
  function sample(d: number) {
    const x = foot.x + dx * d,
      z = foot.z + dz * d
    return { x, z, y: floorAt(track, x, z, foot.y + 0.1) }
  }
  const left = sample(-0.4),
    right = sample(0.4)
  const side = right.y < left.y ? 1 : -1
  const target = side === 1 ? right : left
  const slope = Math.atan2(sample(0.16 * side).y - target.y, 0.24)
  if (
    Math.abs(left.y - right.y) < 0.15 ||
    slope < 0.3 ||
    foot.y - target.y > 1.05 ||
    target.y >= foot.y
  )
    return
  if (
    track.surfaces?.sweep(
      foot.x,
      foot.y,
      foot.z,
      target.x - foot.x,
      target.y - foot.y,
      target.z - foot.z,
    )
  )
    return
  return { side, slope, target }
}
