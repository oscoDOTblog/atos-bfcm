import * as T from 'three'

// What the headset panel shows. Empty strings hide a line.
export interface HudState {
  score: string
  trick: string
  line: string
  raceTime: string
  raceGoal: string
  raceLeft: string
  low: boolean
  // Radians to turn, from where the head faces, to face the next gate.
  arrow: number | null
  kicker: string
  banner: string
}

const width = 1024,
  height = 512,
  font = (size: number) => `italic 800 ${size}px system-ui, sans-serif`

function draw(g: CanvasRenderingContext2D, s: HudState) {
  g.clearRect(0, 0, width, height)
  const plate = (x: number, y: number, w: number, h: number) => {
    g.fillStyle = 'rgba(26, 31, 58, 0.82)'
    g.beginPath()
    g.roundRect(x, y, w, h, 28)
    g.fill()
  }
  const text = (
    t: string,
    x: number,
    y: number,
    size: number,
    color: string,
    align: CanvasTextAlign = 'center',
  ) => {
    g.font = font(size)
    g.textAlign = align
    g.lineWidth = size / 5
    g.strokeStyle = '#1a1f3a'
    g.strokeText(t, x, y)
    g.fillStyle = color
    g.fillText(t, x, y)
  }
  g.textBaseline = 'middle'
  if (s.raceTime) {
    plate(262, 8, 500, 118)
    if (s.arrow !== null) {
      g.save()
      g.translate(322, 67)
      g.rotate(s.arrow)
      g.fillStyle = '#18fcdc'
      g.beginPath()
      g.moveTo(0, -34)
      g.lineTo(28, 30)
      g.lineTo(0, 14)
      g.lineTo(-28, 30)
      g.fill()
      g.restore()
    }
    text(s.raceTime, 520, 52, 58, '#ffffff')
    text(s.raceGoal, 520, 104, 24, '#dadcee')
    text(s.raceLeft, 742, 60, 46, s.low ? '#ff6747' : '#ffb415', 'right')
  }
  if (s.banner) {
    if (s.kicker) text(s.kicker.toUpperCase(), width / 2, 186, 30, '#ffffff')
    const size = s.banner.length > 18 ? 46 : 82
    text(s.banner.toUpperCase(), width / 2, 248, size, '#ffb415')
  }
  plate(0, 330, width, 170)
  text(s.trick, 36, 382, s.trick.length > 26 ? 40 : 52, '#ffffff', 'left')
  text(s.line, 36, 452, 30, '#18fcdc', 'left')
  text(s.score, width - 36, 412, 64, '#ffb415', 'right')
}

// A panel that floats below the view and drifts after the head.
export function vrHud() {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const g = canvas.getContext('2d')!
  const texture = new T.CanvasTexture(canvas)
  texture.colorSpace = T.SRGBColorSpace
  const mesh = new T.Mesh(
    new T.PlaneGeometry(1.0, 0.5),
    new T.MeshBasicMaterial({ map: texture, transparent: true, depthTest: false }),
  )
  mesh.renderOrder = 10
  mesh.visible = false
  let shown = '',
    yaw: number | null = null
  const head = new T.Vector3(),
    ahead = new T.Vector3()
  return {
    mesh,
    show(state: HudState) {
      const key = JSON.stringify({
        ...state,
        arrow: state.arrow === null ? null : Math.round(state.arrow * 20),
      })
      if (key === shown) return
      shown = key
      draw(g, state)
      texture.needsUpdate = true
    },
    // Head pose is in the panel parent's space.
    follow(camera: T.Camera, dt: number) {
      mesh.visible = true
      head.copy(camera.position)
      ahead.set(0, 0, -1).applyQuaternion(camera.quaternion)
      const want = Math.atan2(ahead.x, -ahead.z)
      if (yaw === null) yaw = want
      const turn = Math.atan2(Math.sin(want - yaw), Math.cos(want - yaw))
      // Small glances leave it alone. A real turn brings it round.
      if (Math.abs(turn) > 0.35) yaw += turn * (1 - Math.exp(-4 * dt))
      mesh.position.set(head.x + Math.sin(yaw) * 1.3, head.y - 0.42, head.z - Math.cos(yaw) * 1.3)
      mesh.rotation.set(-0.32, -yaw, 0, 'YXZ')
      return yaw
    },
    hide() {
      mesh.visible = false
      yaw = null
    },
  }
}
