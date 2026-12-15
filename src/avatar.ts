import * as T from 'three'
import { box, ball, pole, batch } from './art.ts'
import { clamp } from './skate.ts'

const ink = 0x18223f,
  pants = 0x304575,
  white = 0xfff5df,
  skin = 0xb86443,
  yellow = 0xffc125
export function skater(jacket = 0xff4525) {
  const root = new T.Group(),
    spin = new T.Group(),
    body = new T.Group(),
    deck = new T.Group()
  root.add(spin)
  spin.add(body, deck)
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
    const elbow = [-0.07 + s * 0.13, 1.02, s * 0.44]
    const wrist = [0.23 + s * 0.15, 0.94 + s * 0.14, s * 0.63]
    pole(body, jacket, [0, 1.34, s * 0.21], elbow, 0.14, 0.115)
    ball(body, jacket, ...(elbow as [number, number, number]), 0.12, 0.12, 0.12)
    pole(body, jacket, elbow, wrist, 0.117, 0.08)
    ball(body, skin, ...(wrist as [number, number, number]), 0.078, 0.09, 0.08)
    pole(body, white, [0, 1.34, s * 0.21], [-0.035 + s * 0.065, 1.18, s * 0.325], 0.141, 0.136)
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
  batch(deck)
  root.traverse((part) => (part.castShadow = false))
  body.rotation.y = -0.72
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
    ) {
      root.position.set(x, y, z)
      root.rotation.set(pitch, -yaw, roll - lean * 0.18, 'YXZ')
      const t = clamp(phase),
        pop = Math.sin(t * Math.PI)
      // Keep the shoes on the deck as the rider lowers into the pop.
      body.scale.y = 1 - 0.18 * crouch
      body.position.y = pop * 0.32 + 0.19 * (1 - body.scale.y)
      body.rotation.z = -lean * 0.13
      spin.rotation.y = trick === 'Backside 360' ? t * Math.PI * 2 : slide ? Math.PI / 2 : 0
      deck.rotation.set(
        pop * 0.21,
        /shove|360 flip/.test(trick) ? t * Math.PI * 2 : 0,
        /flip/.test(trick) ? t * Math.PI * 2 : 0,
        'YXZ',
      )
    },
  }
}
