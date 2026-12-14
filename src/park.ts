import { bridge, bridgeGeometry, bridgeZ } from './bridge.ts'
import * as T from 'three'
import { box, ball, pole, shape, batch } from './art.ts'
import { pier, tokens, banks } from './course.ts'

const navy = 0x24315a,
  coral = 0xff532f,
  gold = 0xffb415,
  cream = 0xfff5db,
  blue = 0x2569de
function terrain() {
  const geo = new T.PlaneGeometry(52, 68, 104, 136).rotateX(-Math.PI / 2).toNonIndexed()
  const pos = geo.attributes.position
  const colors = new Float32Array(pos.count * 3)
  for (let i = 0; i < pos.count; i += 3) {
    let x = 0,
      z = 0
    for (let j = i; j < i + 3; j++) {
      const u = pos.getX(j),
        v = pos.getZ(j)
      pos.setY(j, pier.height(u, v))
      x += u / 3
      z += v / 3
    }
    const outer = Math.min(26 - Math.abs(x), 34 - Math.abs(z))
    let color =
      outer < 0.5 ? gold : outer < 4 ? blue : outer < 4.5 ? cream : outer < 6 ? 0x6999db : 0x8f9abd
    for (const [cx, cz, w, d] of banks) {
      const edge = Math.min(w - Math.abs(x - cx), d - Math.abs(z - cz))
      if (edge > 0)
        color =
          edge < 0.5
            ? cream
            : Math.abs(x - cx) > w - 1.5
              ? navy
              : Math.abs(z - cz) < 1
                ? gold
                : cx < 0
                  ? blue
                  : coral
    }
    const tone = new T.Color(color).multiplyScalar(
      1 + 0.025 * ((Math.floor(x / 3) + Math.floor(z / 3)) % 2),
    )
    for (let j = i; j < i + 3; j++) tone.toArray(colors, j * 3)
  }
  geo.setAttribute('color', new T.BufferAttribute(colors, 3))
  geo.computeVertexNormals()
  const floor = new T.Mesh(
    geo,
    new T.MeshStandardMaterial({ vertexColors: true, flatShading: true }),
  )
  floor.receiveShadow = floor.castShadow = true
  return floor
}
function palm(g: T.Group, x: number, z: number, h: number) {
  const bend = Math.sin(x + z) * 1.7
  pole(g, 0x783e49, [x, 0, z], [x + bend, h, z], 0.33, 0.17)
  for (let i = 0; i < 10; i++) {
    const angle = i * 2.4,
      dx = Math.cos(angle),
      dz = Math.sin(angle),
      y = h + (i % 3) * 0.8
    const leaf = i % 2 ? 0x079783 : 0x076975
    const middle = [x + bend + dx * 1.9, y + 0.65, z + dz * 1.9]
    pole(g, leaf, [x + bend, h, z], middle, 0.1, 0.48)
    pole(g, leaf, middle, [x + bend + dx * 3.8, y - 1.3, z + dz * 3.8], 0.48, 0.01)
  }
}
function skyline() {
  const g = new T.Group()
  let seed = 897
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  box(g, 0x149dbc, 0, -4, 0, 320, 0.1, 320)
  for (let i = 0; i < 100; i++) {
    const a = i * 2.4,
      dist = 60 + rand() * 46,
      x = dist * Math.sin(a),
      z = dist * Math.cos(a),
      h = rand() ** 2 * 25 + 4
    if (Math.abs((a % (2 * Math.PI)) - 0.45) < 0.28) continue
    box(g, [0x8264ac, 0x657aba, 0xb18aba, 0x6964a0][i % 4], x, h / 2 - 5, z, 6, h, 6)
    if (i % 3 === 0) box(g, navy, x, h - 5, z, 3, 3, 3)
    for (let j = 0; j < h - 2; j += 2.2)
      box(g, i % 4 ? 0x474d88 : 0xffb395, x, j - 4, z, 6.06, 0.65, 6.06)
  }
  for (let i = 0; i < 28; i++) {
    const x = rand() * 160 - 80,
      y = rand() * 16 + 10,
      z = i % 2 ? -69 : 69
    for (let j = 0; j < 3; j++)
      ball(g, 0xffe2de, x + j * 4, y + j * 0.68, z, rand() * 6 + 3, 0.35 + rand() * 0.6, 2)
  }
  // Pier supports, palms, trackside pennants and floodlights.
  box(g, navy, 0, -2.1, 0, 57, 4, 73)
  for (const s of [-1, 1]) {
    for (let i = -3; i <= 3; i++) {
      palm(g, 28 * s, 10 * i, 7 + rand() * 8)
      if (Math.abs(i) >= 2) palm(g, 10 * i, 36 * s, 8 + rand() * 6)
      pole(g, navy, [26 * s, 3, 10 * i], [26 * s, 5.7, 10 * i], 0.063)
    }
    for (const y of [3.6, 4.25, 4.9])
      pole(g, y === 4.9 ? gold : navy, [26 * s, y, -30], [26 * s, y, 30], 0.05)
    for (const z of [-26, -5, 20]) {
      const x = 26.7 * s
      pole(g, navy, [x, 0, z], [x, 11, z], 0.115)
      box(g, navy, x, 11, z, 3, 1, 0.4)
      for (let j = -2; j <= 2; j++) box(g, cream, x + j * 0.56, 11, z, 0.43, 0.64, 0.46)
      box(g, coral, x, 7, z, 1.55, 4, 0.1)
      for (let j = -1; j <= 1; j++)
        box(g, cream, x, 7 + j * 0.55, z, 1, 0.28, 0.12).rotation.z = 0.38
    }
  }
  return batch(g)
}
function details() {
  const g = new T.Group()
  // White chevrons mark both entrances. Project the paint onto the deck
  // so it follows the ramp exactly without joining the collision mesh.
  for (const direction of [-1, 1]) {
    for (const distance of [7, 8.15, 9.3]) {
      const x = distance * direction
      for (const side of [-1, 1]) {
        const points = [
          [0, 0],
          [0.5, side * 0.92],
          [0.75, side * 0.92],
          [0.25, 0],
        ]
        const vertices = points.flatMap(([offset, width]) => {
          const u = x + direction * offset
          return [u, bridge.floor(u, bridgeZ, 5)! + 0.014, bridgeZ + width]
        })
        const paint = new T.BufferGeometry()
        paint.setAttribute('position', new T.Float32BufferAttribute(vertices, 3))
        paint.setIndex(direction * side > 0 ? [0, 1, 2, 0, 2, 3] : [2, 1, 0, 3, 2, 0])
        paint.computeVertexNormals()
        shape(g, paint, cream, 0, 0, 0)
      }
    }
    for (let i = -3; i <= 3; i++) {
      box(g, cream, i * 1.5, 4.26, bridgeZ + direction * 1.28, 0.72, 0.012, 0.09)
      box(g, gold, direction * 4.45, 0.01, bridgeZ + i * 0.8, 0.19, 0.018, 0.47).rotation.y =
        0.48 * direction
    }
  }
  for (const r of pier.rails) {
    for (const z of [r.start + 0.2, (r.start + r.end) / 2, r.end - 0.2]) {
      pole(g, navy, [r.x, 0, z], [r.x, r.y, z], 0.065)
      box(g, navy, r.x, 0.05, z, 0.45, 0.1, 0.32)
    }
    pole(g, gold, [r.x, r.y, r.start], [r.x, r.y, r.end], 0.094)
    for (const s of [-1, 1])
      box(g, cream, r.x + s * 0.65, 0.008, (r.start + r.end) / 2, 0.08, 0.015, r.end - r.start)
  }
  for (const { x, z } of pier.boosts) {
    box(g, navy, x, 0.012, z, 3, 0.024, 3.2)
    for (let j = -1; j <= 1; j++)
      for (const side of [-1, 1]) {
        box(g, 0x18fcdc, x + side * 0.55, 0.035, z + j * 0.85, 1.32, 0.025, 0.32).rotation.y =
          -side * 0.48
      }
  }
  for (const s of [-1, 1]) {
    box(g, blue, s * 3.84, 0.006, 20, 0.27, 0.012, 16)
    box(g, cream, s * 3.53, 0.006, 20, 0.13, 0.012, 16)
    for (let i = 0; i < 12; i++)
      box(g, coral, s * 4.25, 0.007, 15 + i, 0.34, 0.014, 0.52).rotation.y = -0.38
    for (let i = 0; i < 5; i++) box(g, cream, s * 1.65, 0.01, 17 + i * 2, 0.1, 0.02, 0.8)
  }
  for (let i = -10; i < 10; i++)
    for (let j = 0; j < 2; j++)
      box(g, (j + i) % 2 ? cream : navy, i * 0.36 + 0.18, 0.012, 26.1 + j * 0.36, 0.36, 0.024, 0.36)
  return batch(g)
}
function chip() {
  const g = new T.Group()
  shape(g, new T.TorusGeometry(0.49, 0.078, 8, 32), gold, 0, 0, 0)
  const path = new T.Shape()
  for (let i = 0; i < 10; i++) {
    const a = (i * Math.PI) / 5,
      r = i % 2 ? 0.18 : 0.39
    const x = r * Math.sin(a),
      y = r * Math.cos(a)
    if (i) path.lineTo(x, y)
    else path.moveTo(x, y)
  }
  path.closePath()
  shape(
    g,
    new T.ExtrudeGeometry(path, {
      depth: 0.08,
      bevelThickness: 0.02,
      bevelSize: 0.02,
      bevelSegments: 1,
    }),
    0xffcd16,
    0,
    0,
    -0.04,
  )
  batch(g)
  const m = g.children[0] as T.Mesh<T.BufferGeometry, T.MeshStandardMaterial>
  m.material.emissive.setHex(0x933500)
  return g
}
export function buildPark(scene: T.Scene) {
  scene.background = new T.Color(0xffb895)
  scene.fog = new T.FogExp2(0xffb7ad, 0.013)
  const sky = new T.Mesh(
    new T.SphereGeometry(180, 48, 32),
    new T.ShaderMaterial({
      side: T.BackSide,
      depthWrite: false,
      vertexShader:
        'varying vec3 v; void main(){v=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
      fragmentShader: `varying vec3 v;
 void main(){
 vec3 d=normalize(v);
 float h=max(d.y,0.);
 vec3 c=mix(vec3(1.,.52,.29),vec3(.88,.27,.43),smoothstep(.02,.3,h));
 c=mix(c,vec3(.085,.31,.85),smoothstep(.18,.69,h));
 float sun=distance(d,normalize(vec3(-.42,.24,-1.)));
 c+=vec3(.6,.29,.08)*exp(-sun*7.);
 if(sun<.113 && (h>.24 || fract(h*38.)>.17))c=vec3(1.,.94,.51);
 gl_FragColor=vec4(c,1.);
 #include <colorspace_fragment>
 }`,
    }),
  )
  scene.add(sky, new T.HemisphereLight(0xfffaff, 0xffcad5, 1.78))
  const light = new T.DirectionalLight(0xffe0b5, 2.15)
  light.position.set(-24, 38, -18)
  light.castShadow = true
  Object.assign(light.shadow.camera, {
    left: -48,
    right: 48,
    top: 48,
    bottom: -48,
    near: 0.1,
    far: 120,
  })
  light.shadow.mapSize.set(2048, 2048)
  light.shadow.normalBias = 0.025
  light.shadow.bias = -0.00025
  const crossing = new T.Mesh(
    bridgeGeometry,
    new T.MeshStandardMaterial({ vertexColors: true, flatShading: true }),
  )
  crossing.castShadow = crossing.receiveShadow = true
  scene.add(light, skyline(), terrain(), details(), crossing)
  const model = chip()
  model.traverse((part) => (part.castShadow = false))
  const chips = tokens.map(() => model.clone())
  scene.add(...chips)
  return (time: number, collected: Set<number>, camera: T.Vector3) => {
    sky.position.copy(camera)
    chips.forEach((m, i) => {
      const [x, z] = tokens[i]
      m.visible = !collected.has(i)
      m.position.set(x, pier.height(x, z) + 2.01 + 0.14 * Math.sin(time * 3 + i), z)
      m.rotation.y = Math.atan2(camera.x - x, camera.z - z) + 0.57 * Math.sin(time * 2 + i)
    })
  }
}
