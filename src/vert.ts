// Curved walls for Original mode: quarter pipes, spines and waves that lean
// past vertical. Each is one profile pulled along a straight line, so riding
// happens on the flattened sheet: s metres up the wall, t metres along it.
import type { Rail } from './rails.ts'
import { clamp } from './motion.ts'

export type Vec = { x: number; y: number; z: number }
export const dot = (a: Vec, b: Vec) => a.x * b.x + a.y * b.y + a.z * b.z
export const cross = (a: Vec, b: Vec): Vec => ({
  x: a.y * b.z - a.z * b.y,
  y: a.z * b.x - a.x * b.z,
  z: a.x * b.y - a.y * b.x,
})
export const along = (a: Vec, k: number, b: Vec): Vec => ({
  x: a.x + b.x * k,
  y: a.y + b.y * k,
  z: a.z + b.z * k,
})
export const unit = (a: Vec): Vec => {
  const length = Math.hypot(a.x, a.y, a.z) || 1
  return { x: a.x / length, y: a.y / length, z: a.z / length }
}
export const angleBetween = (a: Vec, b: Vec) => Math.acos(clamp(dot(a, b), -1, 1))
// Right-handed turn about a unit axis.
export function rotate(v: Vec, axis: Vec, angle: number): Vec {
  const c = Math.cos(angle),
    s = Math.sin(angle),
    k = dot(v, axis) * (1 - c),
    w = cross(axis, v)
  return {
    x: v.x * c + w.x * s + axis.x * k,
    y: v.y * c + w.y * s + axis.y * k,
    z: v.z * c + w.z * s + axis.z * k,
  }
}

export interface WallShape {
  // The foot of the transition at t = 0, and the heading that climbs it.
  x: number
  z: number
  yaw: number
  length: number
  radius: number
  // Radians from flat to the top of the curve, then straight wall in metres.
  sweep: number
  rise?: number
  // Radians the climbing heading turns from t = 0 to the far end, for a
  // rounded corner. Positive wraps around the rider, as in a bowl.
  turn?: number
}

export class Wall {
  readonly shape: WallShape
  readonly arc: number
  readonly reach: number
  readonly lip: { d: number; h: number }
  // Turn of the climbing heading per metre of foot, and the centre the foot
  // curves around.
  readonly bend: number
  readonly centre?: { x: number; z: number }
  // The wall on the other side of a shared lip.
  back?: Wall
  // Walls that carry on past t = 0 and past the far end, with the same profile.
  before?: Wall
  after?: Wall
  coping?: Rail
  constructor(shape: WallShape) {
    this.shape = shape
    const { yaw, radius, sweep, rise = 0 } = shape
    this.arc = radius * sweep
    this.reach = this.arc + rise
    this.bend = (shape.turn ?? 0) / shape.length
    if (this.bend) {
      const out = this.out(0)
      this.centre = { x: shape.x - out.x / this.bend, z: shape.z - out.z / this.bend }
    }
    const top = this.at(this.reach)
    this.lip = { d: top.d, h: top.h }
  }
  // Slope in radians. Past a quarter turn the wall hangs over the rider.
  slope(s: number) {
    return clamp(s / this.shape.radius, 0, this.shape.sweep)
  }
  at(s: number) {
    const { radius } = this.shape
    const slope = this.slope(s)
    const extra = s < 0 ? s : Math.max(0, s - this.arc)
    return {
      d: radius * Math.sin(slope) + extra * Math.cos(slope),
      h: radius * (1 - Math.cos(slope)) + extra * Math.sin(slope),
      slope,
    }
  }
  // Heading that climbs the wall at t, and the climbing and t directions.
  yaw(t: number) {
    return this.shape.yaw + this.bend * t
  }
  out(t: number): Vec {
    const yaw = this.yaw(t)
    return { x: Math.sin(yaw), y: 0, z: -Math.cos(yaw) }
  }
  side(t: number): Vec {
    const yaw = this.yaw(t)
    return { x: Math.cos(yaw), y: 0, z: Math.sin(yaw) }
  }
  // Metres along the ground per unit of t at d out from the foot.
  stretch(d: number) {
    return Math.max(0.05, 1 + this.bend * d)
  }
  world(d: number, t: number, h: number): Vec {
    const out = this.out(t)
    if (this.centre) {
      const r = 1 / this.bend + d
      return { x: this.centre.x + out.x * r, y: h, z: this.centre.z + out.z * r }
    }
    const { x, z } = this.shape,
      side = this.side(t)
    return { x: x + out.x * d + side.x * t, y: h, z: z + out.z * d + side.z * t }
  }
  point(s: number, t: number) {
    const { d, h } = this.at(s)
    return this.world(d, t, h)
  }
  local(p: Vec) {
    if (this.centre) {
      const k = this.bend,
        sign = Math.sign(k)
      const x = (p.x - this.centre.x) * sign,
        z = (p.z - this.centre.z) * sign
      // The out direction through p, measured from the middle of the corner.
      const middle = this.yaw(this.shape.length / 2),
        yaw = Math.atan2(x, -z),
        from = Math.atan2(Math.sin(yaw - middle), Math.cos(yaw - middle))
      return { d: sign * Math.hypot(x, z) - 1 / k, t: this.shape.length / 2 + from / k, h: p.y }
    }
    const x = p.x - this.shape.x,
      z = p.z - this.shape.z,
      out = this.out(0),
      side = this.side(0)
    return { d: x * out.x + z * out.z, t: x * side.x + z * side.z, h: p.y }
  }
  normal(s: number, t: number): Vec {
    const slope = this.slope(s)
    return along({ x: 0, y: Math.cos(slope), z: 0 }, -Math.sin(slope), this.out(t))
  }
  // Unit direction of travel on the sheet. Zero climbs, positive turns right.
  heading(s: number, phi: number, t: number): Vec {
    const slope = this.slope(s),
      out = this.out(t)
    const up = along({ x: 0, y: Math.sin(slope), z: 0 }, Math.cos(slope), out)
    return along(
      { x: up.x * Math.cos(phi), y: up.y * Math.cos(phi), z: up.z * Math.cos(phi) },
      Math.sin(phi),
      this.side(t),
    )
  }
  // Nearest place on the sheet, and the gap to it on the rider's side.
  nearest(d: number, h: number) {
    if (d <= 0) return { s: d, gap: h }
    const { radius, sweep } = this.shape
    const angle = Math.atan2(d, radius - h)
    if (angle <= sweep) return { s: radius * angle, gap: radius - Math.hypot(d, radius - h) }
    const end = this.at(this.arc)
    const du = d - end.d,
      dh = h - end.h
    return {
      s: this.arc + du * Math.cos(sweep) + dh * Math.sin(sweep),
      gap: -du * Math.sin(sweep) + dh * Math.cos(sweep),
    }
  }
  covers(t: number) {
    return t >= 0 && t <= this.shape.length
  }
  // Where a short straight move meets the sheet from the front.
  hit(from: Vec, to: Vec) {
    const a = this.local(from),
      b = this.local(to)
    if (b.d <= 0 || !this.covers(b.t) || Math.min(a.h, b.h) > this.lip.h + 0.02) return
    // Anything past an upright lip is on its deck or the far side of a spine.
    if (this.shape.sweep < 1.6 && a.d >= this.lip.d - 1e-6) return
    const before = this.nearest(a.d, a.h),
      after = this.nearest(b.d, b.h)
    if (after.gap > 0 || before.gap < -0.15 || after.gap >= before.gap) return
    const fraction = clamp(before.gap / (before.gap - after.gap || 1))
    const mix = (p: number, q: number) => p + (q - p) * fraction
    const { s } = this.nearest(mix(a.d, b.d), mix(a.h, b.h))
    if (s <= 0 || s > this.reach) return
    return { wall: this, s, t: mix(a.t, b.t), fraction }
  }
}

export function wallHit(walls: Wall[] | undefined, from: Vec, to: Vec) {
  let best: ReturnType<Wall['hit']>
  for (const wall of walls ?? []) {
    const hit = wall.hit(from, to)
    if (hit && (!best || hit.fraction < best.fraction)) best = hit
  }
  return best
}

// Two walls back to back on one lip.
export function spineWalls(shape: WallShape): [Wall, Wall] {
  const front = new Wall(shape)
  const foot = front.world(front.lip.d * 2, shape.length, 0)
  const back = new Wall({ ...shape, x: foot.x, z: foot.z, yaw: shape.yaw + Math.PI })
  front.back = back
  back.back = front
  return [front, back]
}

// A board's own axes. Level yaw stops describing it once it points at the sky.
export interface Attitude {
  up: Vec
  nose: Vec
}
export function turnBoard(a: Attitude, angle: number) {
  a.nose = unit(rotate(a.nose, a.up, -angle))
}
// Angle to turn right, about the board's up axis, from its nose to a direction.
export function turnTo(a: Attitude, way: Vec) {
  return -Math.atan2(dot(cross(a.nose, way), a.up), dot(a.nose, way))
}
export function tiltToward(a: Attitude, up: Vec, limit: number, hint?: Vec) {
  const angle = angleBetween(a.up, up)
  if (angle < 1e-4) return
  let axis = cross(a.up, up)
  if (Math.hypot(axis.x, axis.y, axis.z) < 1e-4) axis = hint ?? cross(a.up, a.nose)
  axis = unit(axis)
  const turn = Math.min(angle, limit)
  a.up = unit(rotate(a.up, axis, turn))
  a.nose = unit(rotate(a.nose, axis, turn))
}
// Pitch, yaw and roll in the order the avatar applies them.
export function eulerOf({ up, nose }: Attitude) {
  const pitch = Math.asin(clamp(nose.y, -1, 1))
  if (Math.abs(nose.y) > 1 - 1e-9) {
    const s = -Math.sign(nose.y)
    return { pitch, yaw: -Math.atan2(-s * up.x, -s * up.z), roll: 0 }
  }
  const right = cross(nose, up)
  return { pitch, yaw: Math.atan2(nose.x, -nose.z), roll: Math.atan2(right.y, up.y) }
}

// The far end of one wall runs straight on into the start of the next.
export function joinWalls(first: Wall, next: Wall) {
  first.after = next
  next.before = first
}

// Where a rider who has ridden off either end of a wall carries on, if a
// joined wall is there: the overshoot is kept in metres at that height.
export function carryOn(wall: Wall, s: number, t: number) {
  const { length } = wall.shape
  if (t > length && wall.after) {
    const next = wall.after,
      metres = (t - length) * wall.stretch(wall.at(s).d)
    return { wall: next, t: metres / next.stretch(next.at(s).d) }
  }
  if (t < 0 && wall.before) {
    const back = wall.before,
      metres = t * wall.stretch(wall.at(s).d)
    return { wall: back, t: back.shape.length + metres / back.stretch(back.at(s).d) }
  }
}
