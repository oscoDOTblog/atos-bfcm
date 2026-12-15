import * as T from 'three'
import { skater } from './avatar.ts'
import type { TrickPose } from './tricks.ts'
import type { Rider } from './skate.ts'

declare const __SHARED__: boolean
const moves = [
  '',
  'Kickflip',
  'Pop shove-it',
  '360 flip',
  'Backside 360',
  'Boardslide',
  'Hardflip',
  '360 Flip',
  'Ollie',
  'Indy',
  'Method',
  'Nose Grab',
  'Spin',
  'Manual',
  '50-50',
  'Darkslide',
]
export function connect(scene: T.Scene) {
  if (!__SHARED__) return () => 'SOLO'
  const socket = new WebSocket('/pier')
  const peers = new Map<string, { avatar: ReturnType<typeof skater>; target: number[] }>()
  const pool: ReturnType<typeof skater>[] = []
  function remove(id: string) {
    const peer = peers.get(id)
    if (!peer) return
    scene.remove(peer.avatar.root)
    pool.push(peer.avatar)
    peers.delete(id)
  }
  socket.onclose = () => {
    for (const id of peers.keys()) remove(id)
  }
  socket.onmessage = ({ data }) => {
    const { id, pose } = JSON.parse(data)
    if (!pose) return remove(id)
    const peer = peers.get(id)
    if (peer) peer.target = pose
    else {
      const avatar = pool.pop() ?? skater(0x03bfa9)
      avatar.pose(pose[0], pose[1], pose[2], pose[3], pose[4], 0, '', false, 0)
      scene.add(avatar.root)
      peers.set(id, { avatar, target: pose })
    }
  }
  let last = 0
  return (r: Rider, time: number, pose?: TrickPose) => {
    if (socket.readyState !== WebSocket.OPEN) return 'SOLO'
    if (time - last > 0.08) {
      socket.send(
        JSON.stringify([
          r.x,
          r.y,
          r.z,
          r.yaw,
          r.lean,
          pose?.phase ?? r.air / (r.duration || 1),
          moves.indexOf(
            pose?.name.replace(/^Late /, '') ?? (r.rail ? 'Boardslide' : (r.move ?? '')),
          ),
          pose?.degrees ?? 0,
        ]),
      )
      last = time
    }
    for (const {
      avatar,
      target: [x, y, z, yaw, lean, phase, move, degrees],
    } of peers.values()) {
      avatar.root.visible = Math.hypot(x - r.x, y - r.y, z - r.z) > 0.85
      const p = avatar.root.position
      avatar.pose(
        p.x + (x - p.x) * 0.28,
        p.y + (y - p.y) * 0.28,
        p.z + (z - p.z) * 0.28,
        yaw,
        lean,
        phase,
        moves[move],
        ['Boardslide', '50-50', 'Darkslide'].includes(moves[move]),
        0,
        0,
        0,
        degrees,
      )
    }
    return 'RIDERS ONLINE · ' + (1 + peers.size)
  }
}
