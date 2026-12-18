import { BufferGeometry, Color, Float32BufferAttribute } from 'three'
import { MeshSurfaces } from './mesh.ts'
import { Cable, type Rail } from './rails.ts'
import { Wall, joinWalls, spineWalls, type Vec } from './vert.ts'
import { margin } from './box-slide.ts'
import { clamp, type Course } from './skate.ts'

// The second park, for Original mode only. It holds what the pier has no room
// for: vertical walls, tall drops and the surfaces that move the rider.
// North is -Z. Every number is ours. Only the rules come from the reference.
const quarter = Math.PI / 2
const ink = 0x24315a,
  cream = 0xfff5db,
  coral = 0xff532f,
  gold = 0xffb415,
  blue = 0x2569de,
  teal = 0x167b91

// A half-pipe whose east wall is a spine, and a wave that leans past vertical.
export const trench = { south: 34, north: -22 }
const west = new Wall({
  x: -34,
  z: trench.south,
  yaw: -quarter,
  length: trench.south - trench.north,
  radius: 3.4,
  sweep: quarter,
  rise: 0.5,
})
const [east, bay] = spineWalls({
  x: -26,
  z: trench.north,
  yaw: quarter,
  length: trench.south - trench.north,
  radius: 3.4,
  sweep: quarter,
  rise: 0.5,
})
export const wave = new Wall({
  x: -18,
  z: -52,
  yaw: 0,
  length: 34,
  radius: 4.2,
  sweep: (115 * Math.PI) / 180,
})
// The wave's west end curls round a bowl corner into a wall that faces east.
const cornerRadius = 4
export const curl = new Wall({
  x: wave.shape.x - cornerRadius,
  z: wave.shape.z + cornerRadius,
  yaw: -quarter,
  length: (cornerRadius * Math.PI) / 2,
  radius: wave.shape.radius,
  sweep: wave.shape.sweep,
  turn: quarter,
})
joinWalls(curl, wave)
// The half-pipe's west wall rounds its north-west corner.
export const nook = new Wall({
  ...west.shape,
  x: west.shape.x,
  z: trench.north,
  length: (cornerRadius * Math.PI) / 2,
  turn: quarter,
})
joinWalls(west, nook)
const walls = [west, nook, east, bay, wave, curl]

// One lip along walls joined end to end, or shared by the two sides of a spine.
function coping(...on: Wall[]): Rail {
  const run = on[0].back ? [on[0]] : on
  const points = run.flatMap((wall, i) => {
    const pieces = Math.max(1, Math.ceil(Math.abs(wall.shape.turn ?? 0) / 0.1))
    return Array.from({ length: pieces + 1 }, (_, j) =>
      wall.point(wall.reach, (wall.shape.length * j) / pieces),
    ).slice(i ? 1 : 0)
  })
  const rail: Rail = { coping: true, walls: on, points }
  for (const wall of on) wall.coping = rail
  return rail
}

export const tower = { west: 26, east: 44, north: -32, south: -6, top: 10 }
export const roof = { west: 20, east: 26, north: -47, south: 0, top: 6 }
export const lift = { x: 40, north: -58, south: tower.north, halfWidth: 1.5 }
// Steep enough at the lip to come down on the tower instead of into its side.
export const kicker = { from: 1, bend: 4, to: 6.2, north: -20, south: -16, rise: 1.1, top: 3.1 }
export const deckDepth = 5
export const globe = { x: 0, z: -30, radius: 1.9 }
export const lowGravity = { west: 26, north: -32, south: 40 }
export const goalMouth = { x: 33, z: 66, width: 6, height: 2.6 }
export const ballSpot = { x: 33, z: 50 }

function solids() {
  const vertices: number[] = [],
    colors: number[] = []
  const face = (points: Vec[], color: number) => {
    const tone = new Color(color)
    for (let i = 2; i < points.length; i++)
      for (const p of [points[0], points[i - 1], points[i]]) {
        vertices.push(p.x, p.y, p.z)
        colors.push(tone.r, tone.g, tone.b)
      }
  }
  // Pull a convex outline, counterclockwise seen from +W, along a third axis.
  const prism = (
    outline: [number, number][],
    from: number,
    to: number,
    place: (u: number, v: number, w: number) => Vec,
    side: number,
    top = side,
  ) => {
    const near = outline.map(([u, v]) => place(u, v, to)),
      far = outline.map(([u, v]) => place(u, v, from))
    face(near, side)
    face([...far].reverse(), side)
    near.forEach((p, i) => {
      const j = (i + 1) % near.length
      const up = far[i].y + near[j].y > p.y + far[j].y - 1e-9 && outline[i][0] > outline[j][0]
      face([p, far[i], far[j], near[j]], up ? top : side)
    })
  }
  // Outlines in X and Y pulled along Z, and in Z and Y pulled along X.
  const alongZ = (u: number, v: number, w: number) => ({ x: u, y: v, z: w })
  const alongX = (u: number, v: number, w: number) => ({ x: w, y: v, z: -u })
  const block = ({ west, east, north, south, top }: typeof tower, side: number, cap: number) =>
    prism(
      [
        [west, 0],
        [east, 0],
        [east, top],
        [west, top],
      ],
      north,
      south,
      alongZ,
      side,
      cap,
    )
  block(tower, 0x3d5fc4, 0x34c6bf)
  block(roof, coral, gold)
  // The belt ramp up to the tower.
  prism(
    [
      [-lift.south, 0],
      [-lift.north, 0],
      [-lift.south, tower.top],
    ],
    lift.x - lift.halfWidth - 0.5,
    lift.x + lift.halfWidth + 0.5,
    alongX,
    ink,
    0x5d6488,
  )
  prism(
    [
      [kicker.from, 0],
      [kicker.to, 0],
      [kicker.to, kicker.top],
      [kicker.bend, kicker.rise],
    ],
    kicker.north,
    kicker.south,
    alongZ,
    ink,
    teal,
  )
  // Ends, back and deck of each curved wall. The curve itself is ridden on
  // its own sheet, so it stays out of this mesh.
  for (const wall of walls) {
    const { length, sweep } = wall.shape
    const depth = wall.back
      ? wall.lip.d
      : sweep > 1.6
        ? wall.shape.radius + 1.2
        : wall.lip.d + deckDepth
    // Rounded walls are cut into strips along t.
    const strips = Math.max(1, Math.ceil(Math.abs(wall.shape.turn ?? 0) / 0.1))
    const cuts = Array.from({ length: strips + 1 }, (_, i) => (length * i) / strips)
    for (const t of [0, length]) {
      if ((t ? wall.after : wall.before) !== undefined) continue
      const n = 14
      for (let i = 0; i < n; i++) {
        const p = wall.at((wall.reach * i) / n),
          q = wall.at((wall.reach * (i + 1)) / n)
        const quad = [
          wall.world(p.d, t, p.h),
          wall.world(depth, t, p.h),
          wall.world(depth, t, q.h),
          wall.world(q.d, t, q.h),
        ]
        face(t ? quad.reverse() : quad, wall === wave || wall === curl ? coral : ink)
      }
    }
    if (wall.back) continue
    const { d, h } = wall.lip
    for (let i = 0; i < strips; i++) {
      const [t0, t1] = [cuts[i], cuts[i + 1]]
      const [a, b, c, e] = [
        wall.world(d, t0, h),
        wall.world(d, t1, h),
        wall.world(depth, t1, h),
        wall.world(depth, t0, h),
      ]
      face([a, b, c, e], wall === wave || wall === curl ? gold : blue)
      face([e, c, wall.world(depth, t1, 0), wall.world(depth, t0, 0)], ink)
    }
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(vertices, 3))
  geometry.setAttribute('color', new Float32BufferAttribute(colors, 3))
  geometry.computeVertexNormals()
  return geometry
}
export const dockGeometry = solids()
export const dockSurfaces = new MeshSurfaces(dockGeometry)

// Five strings of flags in one line, with a short hop between each.
const flags = Array.from({ length: 5 }, (_, i) => {
  const from = 54 - i * 13.2
  return new Cable({ x: -8, y: i ? 1.1 : 0.8, z: from }, { x: -8, y: 1.1, z: from - 11.6 }, 0.38, 9)
})
const arc: Rail = {
  name: 'globe',
  // Flush ends, so it can be rolled onto from either side.
  points: [
    { x: globe.x, y: 0.08, z: -20 },
    ...Array.from({ length: 25 }, (_, i) => {
      const u = i / 24
      return { x: globe.x, y: 0.08 + 4.3 * Math.sin(Math.PI * u) ** 2, z: -22 - 16 * u }
    }),
    { x: globe.x, y: 0.08, z: -40 },
  ],
}
// 9 m/s at the bottom, accelerating all the way up its arm.
const arm = Math.hypot(24, 8.72)
const crane: Rail = {
  name: 'crane',
  drive: { from: 2, speed: 20, acceleration: (20 ** 2 - 9 ** 2) / (2 * (arm - 7)) },
  points: [
    { x: 14, y: 0.08, z: 34 },
    { x: 14, y: 0.08, z: 32 },
    { x: 14, y: 8.8, z: 8 },
  ],
}

export const bump = { x: 5, z: 14, halfWidth: 1.2, halfLength: 26, top: 0.25 }
const bound = 46
export const dockyard: Course = {
  name: 'Dockyard',
  surfaces: dockSurfaces,
  walls,
  slideBox: bump,
  halfWidth: bound,
  halfLength: 70,
  minZ: -70,
  rails: [
    coping(west, nook),
    coping(east, bay),
    ...flags,
    arc,
    crane,
    { x: -13.5, start: -6, end: 10, y: 0.5 },
    { x: 19, start: 38, end: 50, y: 0.6 },
  ],
  boosts: [
    { x: -30, z: 46 },
    { x: -2, z: 30 },
    { x: -12, z: -38 },
    { x: -5, z: -18 },
    {
      x: (kicker.from + kicker.to) / 2,
      z: (kicker.north + kicker.south) / 2,
      yaw: quarter,
      halfWidth: 2,
      halfLength: 2.6,
      target: { x: 34, y: tower.top, z: -20 },
    },
  ],
  fans: [
    { x: 21.6, y: 0, z: -51, radius: 1.5 },
    { x: 24.4, y: 0, z: -51, radius: 1.5 },
  ],
  belts: [
    {
      x: lift.x,
      z: (lift.north + lift.south) / 2,
      yaw: Math.PI,
      halfWidth: lift.halfWidth,
      halfLength: (lift.south - lift.north) / 2,
      low: 0,
      high: tower.top,
    },
    { x: -2, z: 4, yaw: 0, halfWidth: 1.5, halfLength: 12, low: 0, high: 0 },
  ],
  light: (x, z) => x >= lowGravity.west && z >= lowGravity.north && z <= lowGravity.south,
  drops: (x, z) => x > tower.west && x < tower.east && z > tower.north && z < tower.south,
  height: (x, z) => bump.top * clamp(1 + margin(bump, x, z) * 2),
}
// What the camera has to clear, including the curves.
export function skyline(x: number, z: number) {
  let top = dockyard.height(x, z)
  for (const wall of walls) {
    const { d, t } = wall.local({ x, y: 0, z })
    if (!wall.covers(t) || d <= 0) continue
    const { radius, sweep } = wall.shape
    if (d < Math.min(radius, wall.lip.d))
      top = Math.max(top, radius - Math.sqrt(radius * radius - d * d))
    else if (d < wall.lip.d + (wall.back ? 0 : sweep > 1.6 ? 1.6 : deckDepth))
      top = Math.max(top, wall.lip.h)
  }
  return top
}

export const dockStarts = {
  plaza: { x: -2, z: 60, yaw: 0 },
  pipe: { x: -30, z: 62, yaw: 0 },
  wave: { x: -4, z: -14, yaw: 0 },
  flags: { x: -8, z: 64, yaw: 0 },
  crane: { x: 14, z: 48, yaw: 0 },
  globe: { x: 0, z: -8, yaw: 0 },
  bump: { x: 5, z: 67, yaw: 0 },
  pad: { x: -16, z: -18, yaw: quarter },
  fans: { x: 23, z: -67, yaw: Math.PI },
  tower: { x: 33, z: -28, yaw: Math.PI, y: tower.top },
  ball: { x: 33, z: 40, yaw: Math.PI },
}
