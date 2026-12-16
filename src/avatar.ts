import * as T from 'three'
import { box, ball, pole, batch } from './art.ts'
import { clamp } from './skate.ts'

const ink = 0x18223f,
  pants = 0x304575,
  white = 0xfff5df,
  skin = 0xb86443,
  yellow = 0xffc125
// Hand, fore/aft reach and deck orientation at full extension.
const grips: Record<string, [number, number, number, number]> = {
  Indy: [1, 0, 0.48, 0.21],
  Method: [0, 0, -0.8, 0.21],
  'Nose Grab': [0, -0.46, 0.48, 0.55],
  'Tail Grab': [1, 0.46, -0.28, -0.52],
  Melon: [0, -0.1, -0.52, 0.24],
  Mute: [0, -0.18, 0.56, 0.33],
  Stalefish: [1, 0.19, -0.55, -0.15],
  Judo: [0, -0.3, -0.8, 0.54],
  Crossbone: [0, -0.1, 0.8, -0.38],
  'Tuck Knee': [1, 0.06, 0.83, 0.39],
}
export function skater(jacket = 0xff4525) {
  const root = new T.Group(),
    tumble = new T.Group(),
    spin = new T.Group(),
    body = new T.Group(),
    deck = new T.Group()
  // Somersaults turn about the hips.
  const hips = 0.85
  root.add(tumble)
  tumble.position.y = hips
  tumble.add(spin)
  // Lean along or across the rail after turning the board.
  spin.rotation.order = 'ZXY'
  spin.add(body, deck)
  const arms = [new T.Group(), new T.Group()]
  deck.position.y = 0.12
  box(deck, ink, 0, 0, 0, 0.32, 0.05, 1.02)
  box(deck, 0xff7130, 0, -0.028, 0, 0.32, 0.016, 1.02)
  for (const s of [-1, 1]) {
    ball(deck, ink, 0, 0.02, s * 0.49, 0.16, 0.036, 0.17)
    box(deck, white, 0, -0.042, 0.36 * s, 0.34, 0.05, 0.05)
    for (const side of [-1, 1])
      pole(deck, yellow, [side * 0.13, -0.066, s * 0.36], [side * 0.19, -0.066, s * 0.36], 0.056)
    const foot = s * 0.32
    box(body, white, 0, 0.19, foot, 0.36, 0.078, 0.15).rotation.y = 0.25
    box(body, ink, 0, 0.25, foot, 0.32, 0.11, 0.15).rotation.y = 0.25
    box(body, white, 0.09, 0.263, foot - 0.022, 0.045, 0.12, 0.16)
    const knee = [0.17, 0.54, foot * 1.1]
    pole(body, pants, [0, 0.27, foot], knee, 0.097, 0.135)
    pole(body, pants, knee, [-0.07, 0.85, s * 0.12], 0.14, 0.155)
    ball(body, pants, ...(knee as [number, number, number]), 0.14, 0.135, 0.14)
    const arm = arms[s === -1 ? 0 : 1]
    arm.position.set(0, 1.34, s * 0.21)
    const elbow = [-0.07 + s * 0.13, -0.32, s * 0.23]
    const wrist = [0.23 + s * 0.15, -0.4, s * 0.42]
    pole(arm, jacket, [0, 0, 0], elbow, 0.14, 0.115)
    ball(arm, jacket, ...(elbow as [number, number, number]), 0.12, 0.12, 0.12)
    pole(arm, jacket, elbow, wrist, 0.117, 0.08)
    ball(arm, skin, ...(wrist as [number, number, number]), 0.078, 0.09, 0.08)
    pole(arm, white, [0, 0, 0], [-0.035 + s * 0.065, -0.16, s * 0.115], 0.141, 0.136)
    batch(arm)
  }
  ball(body, pants, -0.07, 0.86, 0, 0.195, 0.17, 0.26)
  ball(body, jacket, -0.03, 1.15, 0, 0.236, 0.367, 0.345)
  ball(body, 0xcd261e, -0.13, 1.36, 0.04, 0.24, 0.148, 0.31)
  // Sling bag with a reflective badge
  box(body, ink, -0.248, 1.16, 0, 0.14, 0.335, 0.395).rotation.x = 0.25
  box(body, yellow, -0.324, 1.19, 0, 0.019, 0.065, 0.16).rotation.x = 0.25
  ball(body, skin, 0.05, 1.6, -0.045, 0.205, 0.24, 0.208)
  ball(body, ink, 0.03, 1.67, 0.008, 0.224, 0.22, 0.215)
  for (let i = -2; i <= 2; i++) ball(body, ink, 0.02 + i * 0.071, 1.55, 0.13, 0.074, 0.112, 0.091)
  ball(body, yellow, 0.03, 1.79, -0.04, 0.25, 0.158, 0.254)
  ball(body, 0xff9621, 0.08, 1.75, -0.26, 0.216, 0.034, 0.19)
  box(body, ink, 0.03, 1.773, 0.209, 0.136, 0.056, 0.015)
  for (const s of [-1, 1]) ball(body, white, 0.04 + s * 0.201, 1.61, -0.046, 0.058, 0.1, 0.102)
  batch(body)
  body.add(...arms)
  batch(deck)
  root.traverse((part) => (part.castShadow = false))
  body.rotation.y = -0.72
  // Rest offsets in shoulder space. Reuse the scratch vectors per skater.
  const wrists = [new T.Vector3(0.08, -0.4, -0.42), new T.Vector3(0.38, -0.4, 0.42)].map((v) =>
    v.normalize(),
  )
  const reach = new T.Vector3(),
    inverse = new T.Matrix4(),
    rotation = new T.Quaternion()
  return {
    root,
    pose(
      x: number,
      y: number,
      z: number,
      yaw: number,
      lean: number,
      phase: number,
      trick: string,
      slide: boolean,
      pitch: number,
      crouch = 0,
      roll = 0,
      degrees = 0,
      railBlend = 1,
      {
        turns = clamp(phase),
        somersault = 0,
        stand = 0,
        side = 1,
        shift = trick === 'Noseslide' ? 1 : trick === 'Tailslide' ? -1 : 0,
      } = {},
    ) {
      root.position.set(x, y, z)
      root.rotation.set(pitch, -yaw, roll - lean * 0.18, 'YXZ')
      const t = clamp(phase)
      tumble.rotation.x = somersault
      const inverted = trick === 'Casper' || trick === 'Nose Casper'
      const primo = trick === 'Primo'
      const grip = grips[trick]
      const grab = grip ? t : 0
      const manual =
        trick === 'Manual' || trick === 'Nose manual' || trick === 'Nosegrind' || trick === '5-0'
      const tilt = trick.startsWith('Nose') ? -1 : 1
      const pop = grab ? 0 : Math.sin(t * Math.PI)
      const twist =
        trick === 'Backside 360'
          ? t * Math.PI * 2
          : slide && trick !== '50-50' && !manual
            ? (side * railBlend * Math.PI) / 2
            : 0
      spin.rotation.y = twist - (degrees * Math.PI) / 180
      // Keep the rear wheels down while the rider shifts weight toward the tail.
      spin.position.x = slide ? 0.32 * shift * railBlend : 0
      spin.rotation.x = inverted ? tilt * 0.22 * t : manual ? tilt * 0.26 : 0
      // A bluntslide stands the board up on its tail.
      const blunt = slide && trick === 'Bluntslide' ? 0.3 * railBlend : 0
      spin.rotation.z = blunt * shift
      const lift = inverted ? 0.06 * t : primo ? 0.045 * t : manual ? 0.095 : 0.32 * blunt
      spin.position.y = lift - hips
      body.scale.y = 1 - 0.18 * crouch - 0.42 * grab
      // Standing riders step off behind the deck with both feet down.
      body.position.x = -0.36 * stand
      body.position.y = pop * 0.32 + 0.19 * (1 - body.scale.y) - 0.15 * stand
      body.rotation.x = manual ? -tilt * 0.08 : trick === 'Nose Grab' ? -0.3 * grab : 0
      body.rotation.z = -lean * 0.13 - grab * 0.28
      arms[0].rotation.set(-0.85 * grab, 0, 0)
      arms[1].rotation.set(grab * 0.92, 0, -0.5 * grab)
      deck.rotation.set(
        pop * 0.21 +
          (grip?.[3] ?? 0) * grab +
          (trick.endsWith('Impossible') ? turns * Math.PI * 2 : 0),
        /shove|shuv|360 flip/i.test(trick)
          ? turns * Math.PI * 2
          : /hardflip/i.test(trick)
            ? turns * Math.PI
            : /varial/i.test(trick)
              ? -turns * Math.PI
              : 0,
        inverted
          ? Math.PI * t
          : primo
            ? Math.PI * 0.5 * t
            : trick === 'Darkslide'
              ? (slide ? Math.max(t, railBlend) : t) * Math.PI
              : /flip/i.test(trick)
                ? turns * Math.PI * 2
                : (grip?.[2] ?? 0) * grab,
        'YXZ',
      )
      // Aim one bent arm at the moving deck, including during a spin.
      if (grab) {
        const index = grip[0]
        const arm = arms[index]
        body.updateMatrix()
        deck.updateMatrix()
        inverse.copy(body.matrix).invert()
        reach.set(Math.sign(grip[2]) * 0.15, 0.04, grip[1])
        reach.applyMatrix4(deck.matrix).applyMatrix4(inverse).sub(arm.position)
        rotation.setFromUnitVectors(wrists[index], reach.normalize())
        arm.quaternion.slerp(rotation, grab)
      }
    },
  }
}
