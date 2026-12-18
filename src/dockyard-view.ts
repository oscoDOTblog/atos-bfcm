import * as T from 'three'
import { ball, batch, box, pole, shape } from './art.ts'
import {
  bump,
  dockGeometry,
  dockyard,
  globe,
  goalMouth,
  kicker,
  lift,
  lowGravity,
  roof,
  tower,
  trench,
  wave,
  curl,
  nook,
} from './dockyard.ts'
import { gateRadius, type Ball, type Trial } from './goals.ts'
import { drawRails } from './park.ts'
import { beltSpeed } from './skate.ts'
import type { Wall } from './vert.ts'

const navy = 0x24315a,
  coral = 0xff532f,
  gold = 0xffb415,
  cream = 0xfff5db,
  blue = 0x2569de,
  mint = 0x18fcdc

function ground() {
  const g = new T.Group()
  const { halfWidth: w, halfLength: l } = dockyard
  box(g, 0x8f9abd, 0, -0.05, 0, 2 * w, 0.1, 2 * l)
  box(g, navy, 0, -2.1, 0, 2 * w + 5, 4, 2 * l + 5)
  // Planks, lanes and a border.
  for (let i = -6; i <= 6; i++) box(g, 0x8792b6, 0, 0.004, i * 10, 2 * w, 0.008, 0.16)
  for (let i = -4; i <= 4; i++) box(g, 0x8792b6, i * 10, 0.004, 0, 0.16, 0.008, 2 * l)
  for (const s of [-1, 1]) {
    box(g, gold, s * (w + 0.25), 0.35, 0, 0.5, 0.8, 2 * l + 1)
    box(g, gold, 0, 0.35, s * (l + 0.25), 2 * w + 1, 0.8, 0.5)
    for (let z = -60; z <= 60; z += 15) {
      pole(g, navy, [s * (w + 0.8), 0, z], [s * (w + 0.8), 9, z], 0.1)
      box(g, navy, s * (w + 0.8), 9, z, 0.4, 0.9, 2.6)
      for (let j = -2; j <= 2; j++) box(g, cream, s * (w + 0.77), 9, z + j * 0.48, 0.44, 0.58, 0.36)
    }
  }
  // Trench floor and the low-gravity strip.
  const length = trench.south - trench.north,
    middle = (trench.south + trench.north) / 2
  box(g, blue, -30, 0.006, middle, 8, 0.012, length)
  box(g, cream, -30, 0.012, middle, 0.25, 0.014, length)
  // On round into the rounded corner.
  shape(
    g,
    new T.CircleGeometry(1 / nook.bend, 20, Math.PI / 2, Math.PI / 2),
    blue,
    nook.centre!.x,
    0.006,
    nook.centre!.z,
  ).rotation.x = -Math.PI / 2
  const { west, south } = lowGravity
  box(
    g,
    0x5b4bb5,
    (west + w) / 2,
    0.006,
    (tower.south + south) / 2,
    w - west,
    0.012,
    south - tower.south,
  )
  for (let i = 0; i < 5; i++)
    for (const side of [-1, 1])
      box(g, 0xa99bff, 35 + side * 0.8, 0.016, 2 + i * 7, 2, 0.016, 0.4).rotation.y = side * 0.48
  for (const { x, z } of dockyard.boosts.filter((b) => !b.target)) {
    box(g, navy, x, 0.012, z, 3, 0.024, 3.2)
    for (let j = -1; j <= 1; j++)
      for (const side of [-1, 1])
        box(g, mint, x + side * 0.55, 0.035, z + j * 0.85, 1.32, 0.025, 0.32).rotation.y =
          -side * 0.48
  }
  // The teal bump.
  const { halfWidth, halfLength, top } = bump
  box(
    g,
    navy,
    bump.x,
    top / 2 - 0.02,
    bump.z,
    halfWidth * 2 + 0.5,
    top - 0.04,
    halfLength * 2 + 0.5,
  )
  box(g, 0x12a8a0, bump.x, top - 0.02, bump.z, halfWidth * 2, 0.04, halfLength * 2)
  for (let i = -6; i <= 6; i++)
    box(g, mint, bump.x, top + 0.004, bump.z + i * 3.8, halfWidth * 1.6, 0.008, 0.16)
  for (const z of [42, 43.2, 44.4])
    for (const side of [-1, 1])
      box(g, cream, bump.x + side * 0.47, 0.015, z, 1.12, 0.026, 0.25).rotation.y = -side * 0.44
  // Globe, with land painted on.
  ball(g, blue, globe.x, 2.1, globe.z, globe.radius, globe.radius, globe.radius)
  for (let i = 0; i < 9; i++) {
    const a = i * 2.4,
      b = Math.sin(i * 1.7) * 0.9
    const [x, y, z] = [Math.cos(a) * Math.cos(b), Math.sin(b), Math.sin(a) * Math.cos(b)]
    ball(g, 0x22b07d, globe.x + x * 1.68, 2.1 + y * 1.68, globe.z + z * 1.68, 0.55, 0.5, 0.6)
  }
  box(g, navy, globe.x, 0.12, globe.z, 1.8, 0.24, 1.8)
  // Crane tower, cab and cable behind its arm.
  for (const [x, z] of [
    [15.6, 5],
    [17.6, 5],
    [15.6, 7],
    [17.6, 7],
  ])
    pole(g, gold, [x, 0, z], [x, 14, z], 0.11)
  for (let y = 1; y < 14; y += 2)
    for (const [a, b] of [
      [
        [15.6, 5],
        [17.6, 5],
      ],
      [
        [15.6, 7],
        [17.6, 7],
      ],
      [
        [15.6, 5],
        [15.6, 7],
      ],
    ])
      pole(g, gold, [a[0], y, a[1]], [b[0], y + 2, b[1]], 0.06)
  box(g, coral, 16.6, 13, 6, 2.4, 2, 2.4)
  box(g, navy, 15.36, 13.1, 6, 0.1, 0.9, 1.6)
  pole(g, navy, [16.6, 14, 6], [14, 8.8, 8.2], 0.05)
  pole(g, navy, [16.6, 14, 6], [14, 5, 18.4], 0.05)
  // Fan housings.
  for (const { x, z, radius } of dockyard.fans!) {
    shape(g, new T.TorusGeometry(radius, 0.12, 8, 28).rotateX(Math.PI / 2), navy, x, 0.05, z)
    shape(g, new T.CylinderGeometry(radius, radius, 0.03, 28), 0x3a4370, x, 0.012, z)
  }
  // Goal frame.
  const { x, z, width, height } = goalMouth
  for (const s of [-1, 1]) {
    pole(g, cream, [x + (s * width) / 2, 0, z], [x + (s * width) / 2, height, z], 0.09)
    pole(g, cream, [x + (s * width) / 2, height, z], [x + (s * width) / 2, 0, z + 2], 0.06)
  }
  pole(g, cream, [x - width / 2, height, z], [x + width / 2, height, z], 0.09)
  for (let i = 0; i <= 10; i++) {
    const u = x - width / 2 + (width * i) / 10
    pole(g, 0xdfe3f5, [u, height, z], [u, 0, z + 2], 0.018)
  }
  for (let i = 1; i < 6; i++) {
    const f = i / 6
    pole(
      g,
      0xdfe3f5,
      [x - width / 2, height * (1 - f), z + 2 * f],
      [x + width / 2, height * (1 - f), z + 2 * f],
      0.018,
    )
  }
  box(g, cream, x, 0.008, z, width, 0.016, 0.14)
  // Anchor posts for the flags.
  for (const rail of dockyard.rails)
    if ('a' in rail)
      for (const { x, y, z } of [rail.a, rail.b]) {
        pole(g, navy, [x, 0, z], [x, y, z], 0.1)
        ball(g, cream, x, y, z, 0.12, 0.12, 0.12)
      }
  drawRails(g, { ...dockyard, rails: dockyard.rails.filter((r) => !('a' in r || 'walls' in r)) })
  return batch(g)
}

// The curve itself, drawn from the same profile it is ridden on.
function curve(wall: Wall, low: number, high: number) {
  const positions: number[] = [],
    colors: number[] = []
  const rows = 18,
    { length } = wall.shape
  const columns = Math.max(Math.round(length / 2), Math.ceil(Math.abs(wall.shape.turn ?? 0) / 0.1))
  const tone = new T.Color()
  for (let i = 0; i < rows; i++)
    for (let j = 0; j < columns; j++) {
      const s0 = (wall.reach * i) / rows,
        s1 = (wall.reach * (i + 1)) / rows
      const t0 = (length * j) / columns,
        t1 = (length * (j + 1)) / columns
      const [a, b, c, d] = [
        wall.point(s0, t0),
        wall.point(s0, t1),
        wall.point(s1, t1),
        wall.point(s1, t0),
      ]
      const edge = i >= rows - 2
      tone.setHex(edge ? cream : i < 3 ? low : high).multiplyScalar(1 + 0.04 * ((i + j) % 2))
      for (const p of [a, b, c, a, c, d]) {
        positions.push(p.x, p.y, p.z)
        colors.push(tone.r, tone.g, tone.b)
      }
    }
  const geo = new T.BufferGeometry()
  geo.setAttribute('position', new T.Float32BufferAttribute(positions, 3))
  geo.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
  geo.computeVertexNormals()
  const mesh = new T.Mesh(
    geo,
    new T.MeshStandardMaterial({ vertexColors: true, side: T.DoubleSide }),
  )
  mesh.receiveShadow = true
  return mesh
}

// Chevrons that slide along a belt.
function belts() {
  const g = new T.Group()
  const marks: { mesh: T.Mesh; from: T.Vector3; way: T.Vector3; length: number; at: number }[] = []
  const paint = new T.MeshStandardMaterial({ color: gold, flatShading: true })
  for (const b of dockyard.belts!) {
    const way = new T.Vector3(Math.sin(b.yaw), 0, -Math.cos(b.yaw))
    const from = new T.Vector3(b.x, b.low, b.z).addScaledVector(way, -b.halfLength)
    const to = new T.Vector3(b.x, b.high, b.z).addScaledVector(way, b.halfLength)
    const length = from.distanceTo(to)
    const bed = new T.Mesh(
      new T.BoxGeometry(b.halfWidth * 2, 0.03, length),
      new T.MeshStandardMaterial({ color: 0x343a5e }),
    )
    bed.position.copy(from).lerp(to, 0.5)
    bed.position.y += 0.012
    bed.lookAt(to.clone().add(new T.Vector3(0, 0.012, 0)))
    bed.receiveShadow = true
    g.add(bed)
    const count = Math.round(length / 2)
    for (let i = 0; i < count; i++)
      for (const side of [-1, 1]) {
        const mark = new T.Mesh(new T.BoxGeometry(b.halfWidth, 0.03, 0.26), paint)
        mark.quaternion.copy(bed.quaternion)
        mark.rotateY(side * 0.5)
        g.add(mark)
        marks.push({
          mesh: mark,
          from: from
            .clone()
            .add(new T.Vector3(way.z, 0, -way.x).multiplyScalar(side * b.halfWidth * 0.42))
            .add(new T.Vector3(0, 0.035, 0)),
          way: to.clone().sub(from).normalize(),
          length,
          at: (i / count) * length,
        })
      }
  }
  return {
    g,
    update(time: number) {
      for (const { mesh, from, way, length, at } of marks)
        mesh.position.copy(from).addScaledVector(way, (at + time * beltSpeed) % length)
    },
  }
}

// Rising streaks and turning blades.
function fans() {
  const g = new T.Group()
  const blades: T.Object3D[] = []
  const count = 16
  const streaks = new T.InstancedMesh(
    new T.BoxGeometry(0.05, 0.7, 0.05),
    new T.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.5,
      depthWrite: false,
    }),
    count * dockyard.fans!.length,
  )
  streaks.frustumCulled = false
  g.add(streaks)
  for (const { x, z, radius } of dockyard.fans!) {
    const hub = new T.Group()
    for (let i = 0; i < 4; i++) {
      const blade = new T.Mesh(
        new T.BoxGeometry(radius * 1.8, 0.03, 0.3),
        new T.MeshStandardMaterial({ color: mint }),
      )
      blade.rotation.y = (i * Math.PI) / 4
      hub.add(blade)
    }
    hub.position.set(x, 0.04, z)
    blades.push(hub)
    g.add(hub)
  }
  const node = new T.Object3D()
  return {
    g,
    update(time: number) {
      blades.forEach((b) => (b.rotation.y = time * 9))
      dockyard.fans!.forEach(({ x, z, radius }, f) => {
        for (let i = 0; i < count; i++) {
          const a = i * 2.4 + time,
            rise = (i / count + time * 0.9) % 1,
            away = radius * (0.35 + 0.5 * ((i * 0.37) % 1))
          node.position.set(x + Math.cos(a) * away, rise * 4.2, z + Math.sin(a) * away)
          node.scale.setScalar(1 - rise * 0.8)
          node.updateMatrix()
          streaks.setMatrixAt(f * count + i, node.matrix)
        }
      })
      streaks.instanceMatrix.needsUpdate = true
    },
  }
}

// Water pouring off the low-gravity end of the tower.
function waterfall() {
  const g = new T.Group()
  const width = tower.east - tower.west
  const strips: T.Mesh[] = []
  for (let i = 0; i < 9; i++) {
    const strip = new T.Mesh(
      new T.BoxGeometry(width / 9 - 0.12, tower.top, 0.08),
      new T.MeshStandardMaterial({ color: i % 2 ? 0x59d7f2 : 0x8be8f7 }),
    )
    strip.position.set(
      tower.west + (width * (i + 0.5)) / 9,
      tower.top / 2 - 0.03,
      tower.south + 0.06,
    )
    g.add(strip)
    strips.push(strip)
  }
  const foam = new T.InstancedMesh(
    new T.BoxGeometry(0.9, 0.16, 0.12),
    new T.MeshBasicMaterial({ color: 0xffffff }),
    40,
  )
  foam.frustumCulled = false
  g.add(foam)
  const node = new T.Object3D()
  return {
    g,
    update(time: number) {
      for (let i = 0; i < 40; i++) {
        const fall = ((i * 0.618) % 1) + time * 0.45
        node.position.set(
          tower.west + 0.6 + ((i * 7.3) % (width - 1.2)),
          tower.top * (1 - (fall % 1) ** 1.5),
          tower.south + 0.13,
        )
        node.updateMatrix()
        foam.setMatrixAt(i, node.matrix)
      }
      foam.instanceMatrix.needsUpdate = true
    },
  }
}

// Pennants hung along every cable, so each string reads as flags.
function pennants() {
  const perCable = 13
  const cables = dockyard.rails.filter((r) => 'a' in r)
  const flag = new T.BufferGeometry()
  flag.setAttribute(
    'position',
    new T.Float32BufferAttribute([0, 0, -0.24, 0, 0, 0.24, 0, -0.5, 0], 3),
  )
  flag.computeVertexNormals()
  const mesh = new T.InstancedMesh(
    flag,
    new T.MeshBasicMaterial({ side: T.DoubleSide }),
    perCable * cables.length,
  )
  mesh.frustumCulled = false
  for (let i = 0; i < mesh.count; i++)
    mesh.setColorAt(i, new T.Color([coral, gold, mint, cream, blue][i % 5]))
  const node = new T.Object3D()
  return {
    mesh,
    update(time: number, live: { points: { x: number; y: number; z: number }[] }[]) {
      live.forEach(({ points }, c) => {
        for (let i = 0; i < perCable; i++) {
          const f = ((i + 0.5) / perCable) * (points.length - 1),
            k = Math.floor(f),
            u = f - k
          const a = points[k],
            b = points[k + 1]
          node.position.set(
            a.x + (b.x - a.x) * u,
            a.y + (b.y - a.y) * u - 0.04,
            a.z + (b.z - a.z) * u,
          )
          node.rotation.z = 0.25 * Math.sin(time * 4 + i + c)
          node.updateMatrix()
          mesh.setMatrixAt(c * perCable + i, node.matrix)
        }
      })
      mesh.instanceMatrix.needsUpdate = true
    },
  }
}

function football() {
  const g = new T.Group()
  ball(g, cream, 0, 0, 0, 0.34, 0.34, 0.34)
  for (let i = 0; i < 8; i++) {
    const a = i * 2.4,
      b = Math.asin(((i + 0.5) / 8) * 2 - 1)
    ball(
      g,
      navy,
      Math.cos(a) * Math.cos(b) * 0.27,
      Math.sin(b) * 0.27,
      Math.sin(a) * Math.cos(b) * 0.27,
      0.11,
      0.11,
      0.11,
    )
  }
  return batch(g)
}

export function buildDockyard(scene: T.Scene) {
  const root = new T.Group()
  scene.add(root)
  const solid = new T.Mesh(
    dockGeometry,
    new T.MeshStandardMaterial({ vertexColors: true, flatShading: true, side: T.DoubleSide }),
  )
  solid.castShadow = solid.receiveShadow = true
  root.add(solid, ground())
  for (const wall of dockyard.walls!)
    root.add(
      wall === wave || wall === curl
        ? curve(wall, 0x167b91, 0x22b3c4)
        : curve(wall, blue, 0x3f82ee),
    )
  // Lips, and a glowing pad on the kicker.
  const trim = new T.Group()
  for (const wall of dockyard.walls!) {
    const pieces = Math.max(1, Math.ceil(Math.abs(wall.shape.turn ?? 0) / 0.1))
    for (let i = 0; i < pieces; i++) {
      const a = wall.point(wall.reach, (wall.shape.length * i) / pieces),
        b = wall.point(wall.reach, (wall.shape.length * (i + 1)) / pieces)
      pole(trim, gold, [a.x, a.y, a.z], [b.x, b.y, b.z], 0.07)
    }
  }
  const middle = (kicker.north + kicker.south) / 2
  const steep = Math.atan2(kicker.top - kicker.rise, kicker.to - kicker.bend)
  for (let i = 0; i < 3; i++)
    for (const side of [-1, 1]) {
      const f = 0.22 + i * 0.28
      const mark = box(
        trim,
        mint,
        kicker.bend + (kicker.to - kicker.bend) * f,
        kicker.rise + (kicker.top - kicker.rise) * f + 0.02,
        middle + side * 0.6,
        0.3,
        0.04,
        1.3,
      )
      mark.rotation.set(0, side * 0.45, steep, 'ZYX')
    }
  for (const x of [roof.west + 0.3, roof.east - 0.3])
    box(
      trim,
      cream,
      x,
      roof.top + 0.01,
      (roof.north + roof.south) / 2,
      0.16,
      0.02,
      roof.south - roof.north,
    )
  for (let i = 0; i < 4; i++)
    for (const side of [-1, 1])
      box(trim, cream, 35 + side * 1, tower.top + 0.012, -24 + i * 4.5, 2.4, 0.02, 0.4).rotation.y =
        side * 0.45
  for (const s of [-1, 1])
    pole(
      trim,
      gold,
      [lift.x + s * (lift.halfWidth + 0.35), 0.35, lift.north],
      [lift.x + s * (lift.halfWidth + 0.35), tower.top + 0.35, lift.south],
      0.06,
    )
  root.add(batch(trim))
  const belt = belts(),
    fan = fans(),
    water = waterfall(),
    flags = pennants(),
    toy = football()
  toy.traverse((part) => (part.castShadow = false))
  root.add(belt.g, fan.g, water.g, flags.mesh, toy)
  // The next gate is bright, and the one after it is faint.
  const gates = [0, 1].map((i) => {
    const ring = new T.Mesh(
      new T.TorusGeometry(gateRadius - 0.1, 0.12, 8, 40),
      new T.MeshBasicMaterial({
        color: i ? 0xffe2a8 : mint,
        transparent: true,
        opacity: i ? 0.35 : 1,
      }),
    )
    const glow = new T.Mesh(
      new T.CircleGeometry(gateRadius - 0.15, 32),
      new T.MeshBasicMaterial({
        color: i ? 0xffe2a8 : mint,
        transparent: true,
        opacity: i ? 0.05 : 0.16,
        side: T.DoubleSide,
        depthWrite: false,
      }),
    )
    ring.add(glow)
    root.add(ring)
    return ring
  })
  const turn = new T.Quaternion(),
    axis = new T.Vector3()
  let x = 0,
    z = 0
  return {
    root,
    update(
      time: number,
      football: Ball,
      trial: Trial | undefined,
      cables: { points: { x: number; y: number; z: number }[] }[],
    ) {
      belt.update(time)
      fan.update(time)
      water.update(time)
      flags.update(time, cables)
      toy.position.set(football.x, football.y, football.z)
      const dx = football.x - x,
        dz = football.z - z,
        far = Math.hypot(dx, dz)
      if (far > 1e-4 && far < 2)
        toy.quaternion.premultiply(
          turn.setFromAxisAngle(axis.set(dz / far, 0, -dx / far), far / football.radius),
        )
      x = football.x
      z = football.z
      gates.forEach((ring, i) => {
        const g =
          trial && !trial.over && trial.phase !== 'over'
            ? trial.race.gates[trial.next + i]
            : undefined
        ring.visible = !!g
        if (!g) return
        ring.position.set(g.x, g.y + 0.5, g.z)
        ring.rotation.y = -g.yaw
        ring.scale.setScalar(i ? 1 : 1 + 0.03 * Math.sin(time * 6))
      })
    },
  }
}
