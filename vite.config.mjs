import moves from './src/peer-moves.json' with { type: 'json' }
import { WebSocketServer } from 'ws'
import { spawnSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'

// Optional ephemeral presence for a shared demo. No score authority or persistence.
function attach({ httpServer }) {
  if (!httpServer || process.env.PIER_SHARED !== '1') return
  const wss = new WebSocketServer({ noServer: true, maxPayload: 512 })
  httpServer.on('upgrade', (req, socket, head) => {
    if (req.url !== '/pier') return
    const origin = req.headers.origin
    const valid = ['https://', 'http://'].some((prefix) => origin === prefix + req.headers.host)
    if (!valid || wss.clients.size >= 12) {
      socket.destroy()
      return
    }
    wss.handleUpgrade(req, socket, head, (client) => {
      const id = randomUUID()
      let last = 0
      const broadcast = (pose) => {
        const payload = JSON.stringify({ id, pose })
        for (const peer of wss.clients) {
          if (peer !== client && peer.readyState === 1 && peer.bufferedAmount < 4096)
            peer.send(payload)
        }
      }
      client.on('error', () => client.terminate())
      client.on('close', () => broadcast(null))
      client.on('message', (data) => {
        if (Date.now() - last < 50) return
        last = Date.now()
        let pose
        try {
          pose = JSON.parse(data.toString())
        } catch {
          return
        }
        if (
          Array.isArray(pose) &&
          pose.length === 8 &&
          pose.every((n) => Number.isFinite(n) && Math.abs(n) < 1e6) &&
          Number.isInteger(pose[6]) &&
          pose[6] >= 0 &&
          pose[6] < moves.length &&
          Math.abs(pose[0]) <= 26 &&
          pose[1] >= 0 &&
          pose[1] <= 14 &&
          pose[2] >= -34 &&
          pose[2] <= 54
        )
          broadcast(pose)
      })
    })
  })
}
// Match the public route even when the browser omits the trailing slash.
function playgroundRoute({ middlewares }) {
  middlewares.use((req, _res, next) => {
    if (req.url) req.url = req.url.replace(/^\/playground\/?(?=\?|$)/, '/playground/index.html')
    next()
  })
}
export default {
  build: {
    rollupOptions: {
      input: { pier: 'index.html', playground: 'playground/index.html' },
    },
  },
  define: {
    __SHARED__: JSON.stringify(process.env.PIER_SHARED === '1'),
    __RIDE_BUILD__: JSON.stringify(
      spawnSync('git', ['describe', '--always', '--dirty'], { encoding: 'utf8' }).stdout?.trim() ||
        'local',
    ),
  },
  plugins: [
    { name: 'pier', configureServer: attach, configurePreviewServer: attach },
    {
      name: 'playground',
      configureServer: playgroundRoute,
      configurePreviewServer: playgroundRoute,
    },
  ],
}
