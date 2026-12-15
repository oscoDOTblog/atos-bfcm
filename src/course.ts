import { bridge, bridgeZ } from './bridge.ts'
import { margin } from './box-slide.ts'
import { Cable } from './rails.ts'
import { clamp, type Course } from './skate.ts'

export const spawn = { x: 0, z: 24, yaw: 0 }
export const bridgeSpawn = { x: -17, z: bridgeZ, yaw: Math.PI / 2 }
export const lineSpawn = { x: 17, z: 22, yaw: Math.PI }
export const rollSpawn = { x: -19, z: 24, yaw: Math.PI }
export const boxSpawn = { x: -20.5, z: 22, yaw: 0 }
export const slideBox = { x: -20.5, z: 2, halfWidth: 1, halfLength: 5, top: 0.25 }
export const cableSpawn = { x: 21.35, z: 27, yaw: 0 }
function span(from: number, to: number) {
  return new Cable({ x: 21.35, y: 1.1, z: from }, { x: 21.35, y: 1.1, z: to }, 0.38, 12)
}
export const wallSpawn = { x: 5.5, z: -5, yaw: 0 }
export const spine = { z: 42, radius: 6 }
export const copingSpawn = { x: -12.8, z: 42.7, yaw: 0.4 }
export const bowlSpawn = { x: -12, z: spine.z, yaw: Math.PI / 2 }
export function bowlDistance(x: number, z: number) {
  return Math.hypot(Math.abs(x) - spine.radius, z - spine.z)
}
function coping(side: number) {
  // Leave the shared spine and the drop-in clear.
  return {
    coping: true,
    points: Array.from({ length: 25 }, (_, i) => {
      const angle = (i / 24) * Math.PI * 0.78 + 0.35
      return {
        x: side * (spine.radius + spine.radius * Math.cos(angle)),
        y: 2.56,
        z: spine.z + side * spine.radius * Math.sin(angle),
      }
    }),
  }
}
export const banks = [
  // x, z, half width, half length, rise
  [0, 7, 4, 5, 2.35],
  [-14, 16, 5, 6, 3],
  [14, 13, 4, 5, 2.4],
  [-16, -11, 6, 7, 3.5],
  [14, -16, 5, 6, 3],
  [0, -24, 5, 4, 2],
]
export const tokens = [
  [0, 17],
  [0, 8],
  [0, -3],
  [0, -14],
  [0, -24],
  [-14, 16],
  [-9, 1],
  [-16, -11],
  [-19, -23],
  [14, 13],
  [8, -3],
  [14, -16],
  [19, -24],
  [17, 25],
  [-18, 25],
]
export const pier: Course = {
  surfaces: bridge,
  slideBox,
  halfWidth: 26,
  halfLength: 54,
  minZ: -34,
  spine,
  rails: [
    { x: -9, start: -5, end: 7, y: 0.75 },
    { x: 8, start: -9, end: 5, y: 0.75 },
    { x: -6, start: 14, end: 26, y: 0.8 },
    { x: 6, start: 15, end: 26, y: 0.8 },
    {
      points: [
        { x: 17, y: 0.74, z: 32 },
        { x: 17, y: 0.74, z: 36 },
        { x: 17.55, y: 1.05, z: 38 },
        { x: 18.55, y: 1.25, z: 40 },
      ],
    },
    {
      points: [
        { x: 19.35, y: 1.18, z: 41.6 },
        { x: 20.35, y: 0.92, z: 43.6 },
        { x: 20.8, y: 0.7, z: 46 },
        { x: 20.8, y: 0.7, z: 49 },
      ],
    },
    coping(-1),
    coping(1),
    // Flush entry and exit, raised center. Both directions are rideable.
    {
      points: [
        { x: -19, y: 0.09, z: 31 },
        { x: -19, y: 0.09, z: 33 },
        { x: -19, y: 0.76, z: 36 },
        { x: -19, y: 0.76, z: 44 },
        { x: -19, y: 0.09, z: 47 },
        { x: -19, y: 0.09, z: 49 },
      ],
    },
    {
      drive: { from: 1.4, speed: 13, acceleration: 10 },
      points: [
        { x: 21.35, y: 0.08, z: 20 },
        { x: 21.35, y: 0.08, z: 18.5 },
        { x: 21.35, y: 1.1, z: 13 },
        { x: 21.35, y: 1.1, z: 12 },
      ],
    },
    span(8, -5),
    span(-6.6, -19.6),
  ],
  boosts: [
    { x: 0, z: 13 },
    { x: -16, z: 1 },
    { x: 14, z: -5 },
    { x: 0, z: -18 },
  ],
  height(x, z) {
    const edge = Math.max(0, Math.abs(x) - 22, -z - 30, z - 50)
    let h = Math.max(0.21 * edge * edge, slideBox.top * clamp(1 + margin(slideBox, x, z) * 2))
    if (z > 32) {
      const deck = clamp(Math.min(16 - Math.abs(x), z - 32, 52 - z) / 3)
      const wall = clamp((bowlDistance(x, z) - 2) / (spine.radius - 2))
      h = Math.max(h, 2.4 * deck * wall ** 2)
    }
    for (const [cx, cz, w, d, rise] of banks) {
      const u = clamp((w - Math.abs(x - cx)) / 1.5)
      const v = clamp((d - Math.abs(z - cz)) / (d - 1))
      h = Math.max(h, rise * u * v)
    }
    return h
  },
}
