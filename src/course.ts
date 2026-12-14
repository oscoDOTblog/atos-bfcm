import { bridge, bridgeZ } from './bridge.ts'
import { clamp, type Course } from './skate.ts'

export const spawn = { x: 0, z: 24, yaw: 0 }
export const bridgeSpawn = { x: -17, z: bridgeZ, yaw: Math.PI / 2 }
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
  halfWidth: 26,
  halfLength: 34,
  rails: [
    { x: -9, start: -5, end: 7, y: 0.75 },
    { x: 8, start: -9, end: 5, y: 0.75 },
    { x: -6, start: 14, end: 26, y: 0.8 },
    { x: 6, start: 15, end: 26, y: 0.8 },
  ],
  boosts: [
    { x: 0, z: 13 },
    { x: -16, z: 1 },
    { x: 14, z: -5 },
    { x: 0, z: -18 },
  ],
  height(x, z) {
    const edge = Math.max(0, Math.abs(x) - 22, Math.abs(z) - 30)
    let h = 0.21 * edge * edge
    for (const [cx, cz, w, d, rise] of banks) {
      const u = clamp((w - Math.abs(x - cx)) / 1.5)
      const v = clamp((d - Math.abs(z - cz)) / (d - 1))
      h = Math.max(h, rise * u * v)
    }
    return h
  },
}
