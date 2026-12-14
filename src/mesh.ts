import { Box3, DoubleSide, FrontSide, Line3, Ray, Vector3, type BufferGeometry } from 'three'
import { MeshBVH } from 'three-mesh-bvh'
import type { Hit, Surfaces } from './terrain.ts'

// Upright capsule. The wheel contact solver owns the small gap below the body.
const radius = 0.22,
  bottom = 0.15 + radius,
  top = 1.95 - radius

// Supply static, world-space triangles with outward winding. Build once per
// course. All Three.js and BVH details live on this side of the adapter.
export class MeshSurfaces implements Surfaces {
  private tree: MeshBVH
  private bounds = new Box3()
  private ray = new Ray()
  private path = new Box3()
  private axis = new Line3()
  private point = new Vector3()
  private onAxis = new Vector3()
  private normal = new Vector3()

  constructor(geometry: BufferGeometry) {
    this.tree = new MeshBVH(geometry, { indirect: true })
    this.tree.getBoundingBox(this.bounds)
  }

  floor(x: number, z: number, ceiling: number) {
    const { min, max } = this.bounds
    if (x < min.x || x > max.x || z < min.z || z > max.z || ceiling < min.y) return
    this.ray.origin.set(x, ceiling, z)
    this.ray.direction.set(0, -1, 0)
    const hit = this.tree.raycastFirst(this.ray, FrontSide)
    if (hit?.face && hit.face.normal.y >= 0.5) return hit.point.y
  }

  cameraFraction(x: number, y: number, z: number, dx: number, dy: number, dz: number) {
    const length = Math.hypot(dx, dy, dz)
    if (!length) return 1
    this.ray.origin.set(x, y, z)
    this.ray.direction.set(dx, dy, dz).normalize()
    const hit = this.tree.raycastFirst(this.ray, DoubleSide, 0, length)
    return hit ? Math.max(0, (hit.distance - 0.2) / length) : 1
  }

  sweep(x: number, y: number, z: number, dx: number, dy: number, dz: number) {
    const { path, axis, point, onAxis, normal } = this
    path.min.set(x + Math.min(0, dx), y + bottom + Math.min(0, dy), z + Math.min(0, dz))
    path.max.set(x + Math.max(0, dx), y + top + Math.max(0, dy), z + Math.max(0, dz))
    path.expandByScalar(radius)
    if (!path.intersectsBox(this.bounds)) return
    let hit: Hit | undefined
    this.tree.shapecast({
      intersectsBounds: (box) => box.intersectsBox(path),
      intersectsTriangle: (triangle) => {
        triangle.getNormal(normal)
        // Upward faces are resolved at board height by the ground probes.
        // A closed mesh also has a downward face for overhead collisions.
        if (normal.y >= 0.5) return
        // Conservative advancement along the separating axis between the
        // capsule spine and this triangle. The step cannot cross a thin wall.
        let f = 0
        for (let i = 0; i < 12 && f <= (hit?.fraction ?? 1); i++) {
          axis.start.set(x + dx * f, y + dy * f + bottom, z + dz * f)
          axis.end.copy(axis.start)
          axis.end.y += top - bottom
          const distance = triangle.closestPointToSegment(axis, point, onAxis)
          if (distance > 1e-8) normal.subVectors(onAxis, point).divideScalar(distance)
          const closing = -(normal.x * dx + normal.y * dy + normal.z * dz)
          if (closing <= 1e-8) break
          if (distance <= radius + 1e-5) {
            hit = { fraction: f, nx: normal.x, ny: normal.y, nz: normal.z }
            break
          }
          f += (distance - radius) / closing
        }
      },
    })
    return hit
  }
}
