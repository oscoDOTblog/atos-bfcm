import { BufferGeometry, Color, Float32BufferAttribute } from 'three'
import { MeshSurfaces } from './mesh.ts'

// The ramps disappear into the two back banks. A free lane runs beneath
// the flat span and the first boost line clears the soffit.
export const bridgeZ = -13.5
const stations = [
  [-16, 1.05],
  [-6, 4.25],
  [6, 4.25],
  [14, 0.55],
]
const halfWidth = 1.8
const thickness = 0.34

type Point = [number, number, number]

function deck() {
  const vertices: number[] = [],
    colors: number[] = []
  const ink = 0x24315a,
    white = 0xfff5db,
    orange = 0xff532f,
    gold = 0xffb415
  function quad(a: Point, b: Point, c: Point, d: Point, color: number) {
    const tone = new Color(color)
    for (const p of [a, b, c, a, c, d]) {
      vertices.push(...p)
      colors.push(tone.r, tone.g, tone.b)
    }
  }
  const edge = (x: number, y: number, offset: number): Point => [x, y, bridgeZ + offset]
  const w = halfWidth
  for (let i = 1; i < stations.length; i++) {
    const [x, y] = stations[i - 1],
      [u, v] = stations[i]
    const a = (z: number, h = 0) => edge(x, y - h, z)
    const b = (z: number, h = 0) => edge(u, v - h, z)
    const stripe = (z0: number, z1: number, color: number) =>
      quad(a(z0), a(z1), b(z1), b(z0), color)
    stripe(-w, -1.6, gold)
    stripe(-1.6, -1.48, white)
    stripe(-1.48, 1.48, i === 2 ? 0x167b91 : 0x2569de)
    stripe(1.48, 1.6, white)
    stripe(1.6, w, gold)
    quad(a(w), a(w, thickness), b(w, thickness), b(w), orange)
    quad(b(-w), b(-w, thickness), a(-w, thickness), a(-w), orange)
    quad(a(-w, thickness), b(-w, thickness), b(w, thickness), a(w, thickness), ink)
    if (i === 1) quad(a(-w), a(-w, thickness), a(w, thickness), a(w), ink)
    if (i === stations.length - 1) quad(b(w), b(w, thickness), b(-w, thickness), b(-w), ink)
  }
  for (const x of [-5.5, 5.5]) {
    const corners = [
      [-0.38, -1.3],
      [-0.38, 1.3],
      [0.38, 1.3],
      [0.38, -1.3],
    ]
    for (let i = 0; i < 4; i++) {
      const [a, b] = corners[i],
        [c, d] = corners[(i + 1) % 4]
      const band = (lo: number, hi: number, color: number) =>
        quad(edge(x + a, lo, b), edge(x + c, lo, d), edge(x + c, hi, d), edge(x + a, hi, b), color)
      band(0, 0.45, ink)
      band(0.45, 0.7, gold)
      band(0.7, 3.55, white)
      band(3.55, 4.25 - thickness, ink)
    }
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(vertices, 3))
  geometry.setAttribute('color', new Float32BufferAttribute(colors, 3))
  geometry.computeVertexNormals()
  return geometry
}
export const bridgeGeometry = deck()
export const bridge = new MeshSurfaces(bridgeGeometry)
