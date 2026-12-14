import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

const materials = new Map<number, T.MeshStandardMaterial>()
export function shape(
  parent: T.Object3D,
  geo: T.BufferGeometry,
  color: number,
  x: number,
  y: number,
  z: number,
) {
  if (!materials.has(color))
    materials.set(color, new T.MeshStandardMaterial({ color, flatShading: true }))
  const mesh = new T.Mesh(geo, materials.get(color)!)
  mesh.position.set(x, y, z)
  parent.add(mesh)
  return mesh
}
export function box(
  p: T.Object3D,
  c: number,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  d: number,
) {
  return shape(p, new T.BoxGeometry(w, h, d), c, x, y, z)
}
export function ball(
  p: T.Object3D,
  c: number,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  d: number,
) {
  const m = shape(p, new T.SphereGeometry(1, 12, 9), c, x, y, z)
  m.scale.set(w, h, d)
  return m
}
export function pole(p: T.Object3D, c: number, a: number[], b: number[], r: number, end = r) {
  const start = new T.Vector3(...a),
    finish = new T.Vector3(...b),
    mid = start.clone().lerp(finish, 0.5)
  const m = shape(
    p,
    new T.CylinderGeometry(end, r, start.distanceTo(finish), 8),
    c,
    mid.x,
    mid.y,
    mid.z,
  )
  m.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), finish.sub(start).normalize())
  return m
}
// Bake each rigid part once, including its palette, to avoid a draw per detail.
export function batch(group: T.Group) {
  const geos = group.children.map((child) => {
    const m = child as T.Mesh<T.BufferGeometry, T.MeshStandardMaterial>
    m.updateMatrix()
    const g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone()
    g.applyMatrix4(m.matrix)
    g.deleteAttribute('uv')
    const colors = new Float32Array(g.attributes.position.count * 3)
    for (let i = 0; i < colors.length; i += 3) m.material.color.toArray(colors, i)
    g.setAttribute('color', new T.BufferAttribute(colors, 3))
    m.geometry.dispose()
    return g
  })
  const mesh = new T.Mesh(
    mergeGeometries(geos),
    new T.MeshStandardMaterial({ vertexColors: true, flatShading: true }),
  )
  mesh.castShadow = mesh.receiveShadow = true
  group.clear().add(mesh)
  return group
}
