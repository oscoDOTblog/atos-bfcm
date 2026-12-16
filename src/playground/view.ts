import * as T from 'three'
import { batch, box, pole } from '../art.ts'
import { skater } from '../avatar.ts'
import { gravity } from '../motion.ts'
import { atDistance, pathOf } from '../rails.ts'
import type { Rider } from '../skate.ts'
import type { Cue, Track } from './simulation.ts'
import { effects } from './feel.ts'

const up = new T.Vector3(0, 1, 0)
type Point = { x: number; y: number; z: number }
const point = (p: Point) => new T.Vector3(p.x, p.y, p.z)

function plaza(scene: T.Scene) {
  const city = new T.Group(),
    outer = new T.Group()
  let seed = 17
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  for (let i = 0; i < 95; i++) {
    const a = i * 2.4,
      d = 53 + random() * 26
    const height = 4 + random() ** 2 * 20
    const x = Math.sin(a) * d,
      z = Math.cos(a) * d
    const width = 3 + random() * 6
    box(city, i % 2 ? 0x7885ba : 0xa99dc5, x, height / 2 - 2, z, width, height, 5)
    if (i % 3 === 0) box(city, 0x747fa5, x, height - 2, z, width * 0.6, 2, 3)
  }
  for (const sign of [-1, 1]) {
    for (const x of [-12, 0, 12]) box(city, 0x9a9fba, x, 0.5, 31 * sign, 11.96, 1, 1)
    for (let i = -3; i <= 3; i++) {
      const z = i * 9
      box(city, 0xa1a8ba, sign * 22, 0.47, z, 1, 0.94, 8.88)
      box(city, 0x565c7c, sign * 22, 1, z, 1, 0.13, 8.88)
      if (i % 2 === 0) {
        pole(city, 0x656d92, [sign * 20, 0, z], [sign * 20, 7, z], 0.09)
        box(city, 0x353c59, sign * 20, 7, z, 0.45, 0.78, 2.8)
        for (const dz of [-1, -0.35, 0.35, 1])
          box(city, 0xfff8e1, sign * 19.76, 7, z + dz, 0.05, 0.57, 0.55)
        box(city, i === 0 ? 0xff633e : 0x46518d, sign * 20, 4, z + 1.1, 0.05, 3.3, 1.88)
        for (let j = 0; j < 3; j++)
          box(city, 0xfffefa, sign * 19.95, 3.25 + j * 0.34, z + 1.1, 0.03, 0.16, 1.1)
      }
    }
    for (const x of [-21, 21]) box(city, 0x9a9fba, x, 0.5, 31 * sign, 5.96, 1, 1)
    // Long painted sidelines, alternated with metre marks.
    for (let i = -30; i <= 30; i++) {
      box(
        city,
        0xf9faf8,
        sign * (3.1 + (i % 5 === 0 ? 0.13 : 0)),
        0.009,
        i,
        i % 5 === 0 ? 0.55 : 0.29,
        0.01,
        0.043,
      )
    }
    box(city, 0xfafaff, sign * 2.85, 0.008, 0, 0.055, 0.01, 61)
    box(city, 0x6878af, sign * 10, 0.008, 0, 0.15, 0.01, 61)
    for (let i = -2; i <= 2; i++) {
      const z = i * 11
      // The sandbox's quarter pipes cover the end benches.
      const group = Math.abs(i) === 2 ? outer : city
      box(group, 0x7883a6, sign * 15, 0.18, z, 3, 0.36, 7)
      box(group, 0xe9e6f0, sign * 15, 0.39, z, 3.1, 0.08, 7.1)
      box(group, 0xff6843, sign * 13.47, 0.29, z, 0.04, 0.1, 7)
    }
  }
  for (let i = 0; i < 3; i++)
    for (const s of [-1, 1])
      box(city, 0xffffff, s * 0.27, 0.015, 1.4 + i * 0.59, 0.65, 0.01, 0.14).rotation.y = -s * 0.53
  const ground = new T.Mesh(
    new T.PlaneGeometry(50, 66),
    new T.MeshStandardMaterial({ color: 0xc3c6d0, roughness: 1 }),
  )
  ground.rotation.x = -Math.PI / 2
  ground.receiveShadow = true
  const grid = new T.GridHelper(64, 32, 0x9195ad, 0x9195ad)
  grid.scale.x = 0.75
  grid.position.y = 0.004
  grid.material.transparent = true
  grid.material.opacity = 0.45
  const scenery = batch(city)
  scenery.children[0].castShadow = false
  const benches = batch(outer)
  benches.children[0].castShadow = false
  scene.add(ground, grid, scenery, benches)

  const sky = new T.Mesh(
    new T.SphereGeometry(132, 40, 22),
    new T.ShaderMaterial({
      side: T.BackSide,
      depthWrite: false,
      vertexShader: `varying vec3 d;
      void main(){d=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader: `varying vec3 d;
      void main(){
        vec3 n=normalize(d);
        vec3 c=mix(vec3(1.,.75,.59),vec3(.36,.62,1.),smoothstep(-.02,.45,n.y));
        float radius=distance(n,normalize(vec3(-.93,.19,-.55)));
        c=mix(c,vec3(1.,.95,.71),1.-smoothstep(.073,.076,radius));
        gl_FragColor=vec4(c,1.);
        #include <colorspace_fragment>
      }`,
    }),
  )
  scene.add(sky)
  return { sky, ground, grid, benches }
}

// Sample the height field on a 0.2 m grid. Shade flats, slopes and
// raised tops differently so transitions read at a glance.
function terrain(track: Track) {
  const geometry = new T.PlaneGeometry(48, 64, 240, 320)
  geometry.rotateX(-Math.PI / 2)
  const pos = geometry.attributes.position
  const colors = new Float32Array(pos.count * 3)
  const color = new T.Color()
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i),
      z = pos.getZ(i)
    const h = track.height(x, z)
    pos.setY(i, h)
    const e = 0.2
    const slope =
      Math.hypot(
        track.height(x + e, z) - track.height(x - e, z),
        track.height(x, z + e) - track.height(x, z - e),
      ) /
      (2 * e)
    color.setHex(
      slope > 1.4
        ? 0x6d7fc2
        : slope > 0.12
          ? h < -0.02
            ? 0x93a8e3
            : 0x9aa9dd
          : h > 0.3
            ? 0xe4e1ea
            : h < -0.02
              ? 0xb3c3ee
              : 0xc3c6d0,
    )
    color.toArray(colors, i * 3)
  }
  geometry.setAttribute('color', new T.BufferAttribute(colors, 3))
  geometry.computeVertexNormals()
  const mesh = new T.Mesh(
    geometry,
    new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 }),
  )
  // Receiving only. Self-shadowing a 0.2 m grid causes acne on flat tops.
  mesh.receiveShadow = true
  return mesh
}

function geometry(track: Track) {
  const frame = new T.Group(),
    guide = new T.Group()
  const tint = new T.MeshBasicMaterial({
    color: 0x00d9ee,
    transparent: true,
    opacity: 0.19,
    depthWrite: false,
    side: T.DoubleSide,
  })
  const border = new T.LineDashedMaterial({ color: 0x007d97, dashSize: 0.22, gapSize: 0.12 })
  for (const d of track.decks) {
    box(frame, 0x8d93b3, d.x, d.height / 2, d.z, d.width, d.height, d.depth)
    box(frame, 0xe9e6f0, d.x, d.height - 0.02, d.z, d.width + 0.04, 0.04, d.depth + 0.04)
    box(frame, 0xff6843, d.x, d.height - 0.06, d.z - d.depth / 2 - 0.02, d.width, 0.08, 0.02)
  }
  for (const rail of track.rails) {
    const { segments, length } = pathOf(rail)
    const ends = [segments[0].a, ...segments.map((s) => s.b)]
    for (const s of segments) {
      const a = point(s.a),
        b = point(s.b)
      a.y -= 0.055
      b.y -= 0.055
      pole(frame, 0xff581b, a.toArray(), b.toArray(), 0.061)
      pole(
        frame,
        0xffad32,
        a.clone().addScaledVector(up, 0.039).toArray(),
        b.clone().addScaledVector(up, 0.039).toArray(),
        0.028,
      )
    }
    const posts = Math.ceil(length / 2.35)
    for (let i = 0; i <= posts; i++) {
      const p = atDistance(rail, 0.12 + ((length - 0.24) * i) / posts, 1)
      box(frame, 0x31364e, p.x, (p.y - 0.08) / 2, p.z, 0.096, p.y - 0.08, 0.096)
      box(frame, 0x303046, p.x, 0.04, p.z, 0.4, 0.08, 0.26)
      box(frame, 0xff5823, p.x, p.y - 0.16, p.z, 0.12, 0.14, 0.12)
    }
    // Store a horizontal normal for each joint. Scale the strip from
    // the centerline when the projected deck clearance changes.
    const vertices: number[] = [],
      indices: number[] = []
    const sides = [-1, 1]
    const lines = sides.map(
      () =>
        new T.Line(
          new T.BufferGeometry().setAttribute(
            'position',
            new T.BufferAttribute(new Float32Array(ends.length * 3), 3),
          ),
          border,
        ),
    )
    const normals = ends.map((p, i) => {
      const delta = point(ends[Math.min(i + 1, ends.length - 1)]).sub(
        point(ends[Math.max(i - 1, 0)]),
      )
      delta.y = 0
      if (i > 0) indices.push(2 * i - 2, 2 * i - 1, 2 * i, 2 * i, 2 * i - 1, 2 * i + 1)
      vertices.push(p.x, p.y, p.z, p.x, p.y, p.z)
      return delta.cross(up).normalize()
    })
    const surface = new T.BufferGeometry().setAttribute(
      'position',
      new T.Float32BufferAttribute(vertices, 3),
    )
    surface.setIndex(indices)
    const strip = new T.Mesh(surface, tint)
    strip.userData.resize = (radius: number) => {
      ends.forEach((p, i) =>
        sides.forEach((sign, j) => {
          const v = point(p).addScaledVector(normals[i], radius * sign)
          surface.attributes.position.setXYZ(i * 2 + j, v.x, v.y, v.z)
          lines[j].geometry.attributes.position.setXYZ(i, v.x, v.y, v.z)
        }),
      )
      surface.attributes.position.needsUpdate = true
      surface.computeBoundingSphere()
      for (const l of lines) {
        l.geometry.attributes.position.needsUpdate = true
        l.geometry.computeBoundingSphere()
        l.computeLineDistances()
      }
    }
    guide.add(strip, ...lines)
  }
  return { body: batch(frame), guide, tint, border }
}

// Preview the release at the current speed and charge, then sample the
// ballistic path to the predicted rail crossing or the flat deck.
function trajectory(r: Rider, track: Track) {
  let origin = r
  if (!r.air) {
    origin = r.previewPop(track)
  }
  const plan = origin.railTarget
  const t =
    plan?.time ??
    (origin.vy + Math.sqrt(Math.max(0, origin.vy ** 2 + 2 * gravity * origin.y))) / gravity
  const p = plan
    ? atDistance(plan.rail, plan.distance, plan.sign)
    : {
        x: origin.x + t * origin.speed * Math.sin(origin.yaw),
        z: origin.z - t * origin.speed * Math.cos(origin.yaw),
        y: 0,
      }
  return { p, t, origin }
}

export function view(host: HTMLElement) {
  const renderer = new T.WebGLRenderer({ antialias: true, alpha: false })
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.6))
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = T.PCFShadowMap
  host.append(renderer.domElement)
  const scene = new T.Scene(),
    camera = new T.PerspectiveCamera(48, 1, 0.04, 180)
  scene.fog = new T.FogExp2(0xf5dce0, 0.022)
  const sun = new T.DirectionalLight(0xffecd2, 2.05)
  sun.castShadow = true
  sun.shadow.mapSize.set(1536, 1536)
  Object.assign(sun.shadow.camera, {
    left: -17,
    right: 17,
    top: 17,
    bottom: -17,
    near: 0.2,
    far: 65,
  })
  sun.shadow.normalBias = 0.013
  sun.shadow.bias = -0.0001
  scene.add(sun, sun.target, new T.HemisphereLight(0xfff8fb, 0x9eaee6, 1.81))
  const { sky, ground, grid, benches } = plaza(scene)
  let floor: T.Mesh<T.BufferGeometry, T.Material> | undefined
  const avatar = skater()
  avatar.root.traverse((part) => (part.castShadow = true))
  const dots = new T.InstancedMesh(
    new T.SphereGeometry(0.043, 8, 6),
    new T.MeshBasicMaterial({ color: 0xffdb32 }),
    24,
  )
  dots.frustumCulled = false
  const ring = new T.Mesh(
    new T.RingGeometry(0.24, 0.32, 40),
    new T.MeshBasicMaterial({ color: 0xffdc31, side: T.DoubleSide }),
  )
  ring.rotation.x = -Math.PI / 2
  const center = new T.Mesh(new T.CircleGeometry(0.095, 24), ring.material)
  ring.add(center)
  scene.add(avatar.root, dots, ring)
  const feel = effects(scene)
  const resize = () => {
    const { clientWidth: w, clientHeight: h } = host
    if (!w || !h) return
    renderer.setSize(w, h, false)
    camera.aspect = w / h
    camera.updateProjectionMatrix()
  }
  new ResizeObserver(resize).observe(host)
  resize()
  let parts: ReturnType<typeof geometry> | undefined
  let lastTrack: Track | undefined,
    width = -1,
    follow = 0,
    fov = 48,
    dip = 0
  const matrix = new T.Matrix4()
  const aim = new T.Vector3(),
    goal = new T.Vector3()
  return (
    track: Track,
    r: Rider,
    angle: number,
    arc: boolean,
    zone: boolean,
    dt: number,
    reset: boolean,
    cues: Cue[] = [],
    elapsed = dt,
  ) => {
    if (track !== lastTrack) {
      if (parts) {
        scene.remove(parts.body, parts.guide)
        for (const group of [parts.body, parts.guide])
          group.traverse((obj) => {
            if (obj instanceof T.Mesh || obj instanceof T.Line) obj.geometry.dispose()
          })
        parts.tint.dispose()
        parts.border.dispose()
        ;(parts.body.children[0] as T.Mesh<T.BufferGeometry, T.Material>).material.dispose()
      }
      parts = geometry(track)
      scene.add(parts.body, parts.guide)
      if (floor) {
        scene.remove(floor)
        floor.geometry.dispose()
        floor.material.dispose()
        floor = undefined
      }
      if (track.terrain) scene.add((floor = terrain(track)))
      ground.visible = grid.visible = benches.visible = !track.terrain
      lastTrack = track
      width = -1
    }
    const radius = r.assist?.radius ?? 1
    if (width !== radius) {
      parts!.guide.children.forEach((m) => m.userData.resize?.(radius))
      width = radius
    }
    parts!.guide.visible = zone && r.assist?.strength !== 0
    const blend = r.railBlend,
      offset = r.railOffset
    avatar.pose(
      r.x + offset.x * (1 - blend),
      r.y + offset.y * (1 - blend),
      r.z + offset.z * (1 - blend),
      r.yaw + offset.yaw * (1 - blend),
      r.lean,
      r.air / (r.duration || 1),
      '50-50',
      !!r.rail,
      r.pitch,
      Math.max(r.crouch, r.compression),
      r.roll,
      (r.boardSpin * 180) / Math.PI,
      blend,
    )
    const catchFlash = !!r.rail && r.railAge < 0.14
    dots.visible = arc && !r.rail
    ring.visible = dots.visible || catchFlash
    if (dots.visible) {
      const { origin, t, p } = trajectory(r, track)
      for (let i = 0; i < dots.count; i++) {
        const f = (i + 1) / (dots.count + 1),
          time = t * f
        const y = origin.y + origin.vy * time - 0.5 * gravity * time * time
        dots.setMatrixAt(
          i,
          matrix.makeTranslation(
            origin.x + (p.x - origin.x) * f,
            y + 0.092,
            origin.z + (p.z - origin.z) * f,
          ),
        )
      }
      dots.instanceMatrix.needsUpdate = true
      ring.position.set(p.x, p.y + 0.045, p.z)
      ring.scale.setScalar(1)
      ring.material.color.setHex(0xffd52e)
    } else if (catchFlash) {
      ring.position.set(r.x, r.y + 0.07, r.z)
      ring.scale.setScalar(1.4 - r.railAge * 8)
      ring.material.color.setHex(0xb9ff57)
    }
    for (const cue of cues) feel.cue(cue, r)
    feel.frame(r, track, elapsed, reset)
    const diff = r.yaw - follow
    follow = reset
      ? r.yaw
      : follow + Math.atan2(Math.sin(diff), Math.cos(diff)) * (1 - Math.exp(-dt * 12))
    const side = angle === 0 ? 0.92 : angle === 1 ? 0 : Math.PI / 2
    const scale = Math.max(1, 1.18 / camera.aspect)
    const range = (angle === 2 ? 6 : 5.5) * Math.min(1.65, scale)
    const height = angle === 1 ? 2.4 : angle === 2 ? 1.3 : 2.05
    const ahead = angle === 1 ? 2.9 : 1.9
    // Look ahead along the rail or toward a targeted landing, so upcoming
    // bends and transfers enter the frame before the rider reaches them.
    goal.set(r.x + Math.sin(follow) * ahead, r.y + 0.92, r.z - Math.cos(follow) * ahead)
    if (r.rail) {
      const length = pathOf(r.rail).length
      const p = atDistance(
        r.rail,
        Math.min(length, Math.max(0, r.railDistance + r.railDirection * 4)),
        r.railDirection,
      )
      goal.lerp(new T.Vector3(p.x, p.y + 0.6, p.z), 0.45)
    } else if (r.railTarget) {
      const t = r.railTarget
      const p = atDistance(t.rail, t.distance, t.sign)
      goal.lerp(new T.Vector3(p.x, p.y + 0.6, p.z), 0.35)
    }
    if (reset) aim.copy(goal)
    else aim.lerp(goal, 1 - Math.exp(-dt * 9))
    // Widen the view with speed and settle the camera briefly on landing.
    const target = 48 + 10 * Math.min(1, Math.max(0, (r.speed - 6) / 9)) ** 1.5
    fov = reset ? target : fov + (target - fov) * (1 - Math.exp(-dt * 3))
    if (Math.abs(camera.fov - fov) > 0.01) {
      camera.fov = fov
      camera.updateProjectionMatrix()
    }
    dip = Math.max(r.compression * 0.22, dip * Math.exp(-dt * 10))
    camera.position.set(
      r.x + Math.sin(side - follow) * range,
      r.y + height * scale ** 0.5 - dip,
      r.z + Math.cos(side - follow) * range,
    )
    camera.lookAt(aim.x, aim.y - dip * 0.5, aim.z)
    sky.position.copy(camera.position)
    sun.position.set(r.x - 11, 19, r.z - 10)
    sun.target.position.set(r.x, 0, r.z)
    renderer.render(scene, camera)
  }
}
