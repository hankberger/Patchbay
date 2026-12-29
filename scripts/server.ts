import { createServer } from 'node:http'
import { WebSocketServer, WebSocket } from 'ws'
import { validPose } from '../src/world.ts'
import type { Visitor } from '../src/world.ts'

export type Page = { html: string; version: string; files: Map<string, Buffer> }
type Client = { ws: WebSocket; person: Visitor; alive: boolean }
function send(ws: WebSocket, data: unknown) {
  if (ws.readyState === WebSocket.OPEN && ws.bufferedAmount < 64 * 1024) ws.send(JSON.stringify(data))
}
function matches(origin: string | undefined, host: string | undefined) {
  try {
    const url = new URL(origin ?? '')
    return ['https:', 'http:'].includes(url.protocol) && url.host === host
  } catch {
    return false
  }
}

/** Read-only scene snapshot. Live visitors share camera poses, never authoring privileges. */
export async function serve(options: { page: Page; host: string; port: number }) {
  const clients = new Set<Client>()
  let serial = 0,
    dirty = false
  const wss = new WebSocketServer({ noServer: true, maxPayload: 512, perMessageDeflate: false })
  const server = createServer((req, res) => {
    const path = req.url?.split('?')[0] ?? ''
    const { page } = options
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405).end()
      return
    }
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('Cache-Control', 'no-store')
    if (path === '/healthz') {
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(
        JSON.stringify({
          app: 'Patchbay',
          protocol: 2,
          version: page.version,
          visitors: clients.size,
          assets: page.files.size,
        })
      )
      return
    }
    const hash = /^\/content\/([0-9a-f]{64})$/.exec(path)?.[1]
    const file = hash && page.files.get(hash)
    if (file) {
      res
        .writeHead(200, {
          'Content-Type': 'application/octet-stream',
          'Cross-Origin-Resource-Policy': 'same-origin',
          'Content-Length': file.length,
          'Cache-Control': 'public, max-age=31536000, immutable',
        })
        .end(file)
      return
    }
    if (path === '/favicon.ico') {
      res.writeHead(204).end()
      return
    }
    if (path !== '/' && path !== '/index.html') {
      res.writeHead(404).end('Not found')
      return
    }
    res.setHeader('Content-Type', 'text/html; charset=utf-8')
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; connect-src 'self' blob:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"
    )
    res.end(page.html)
  })
  const people = () => [...clients].map((c) => c.person)
  server.on('upgrade', (req, socket, head) => {
    if (req.url !== '/live' || !matches(req.headers.origin, req.headers.host) || clients.size >= 40) {
      socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n')
      return
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      const person: Visitor = { id: ++serial }
      const client = { ws, person, alive: true }
      clients.add(client)
      send(ws, { type: 'hello', id: person.id, version: options.page.version, people: people() })
      dirty = true
      let last = 0,
        received = 0,
        start = Date.now()
      ws.on('pong', () => {
        client.alive = true
      })
      ws.on('error', () => ws.terminate())
      ws.on('close', () => {
        clients.delete(client)
        dirty = true
      })
      ws.on('message', (raw, binary) => {
        const now = Date.now()
        if (now - start > 1000) {
          received = 0
          start = now
        }
        if (++received > 40 || binary) {
          ws.close(1008)
          return
        }
        if (now - last < 60) return
        try {
          const camera: unknown = JSON.parse(raw.toString())
          if (!validPose(camera)) return
          person.camera = { eye: camera.eye, target: camera.target }
          last = now
          dirty = true
        } catch {
          /* Ignore malformed poses. */
        }
      })
    })
  })
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(options.port, options.host, () => {
      server.off('error', reject)
      resolve()
    })
  })
  const broadcast = setInterval(() => {
    if (!dirty) return
    dirty = false
    const data = { type: 'people', people: people() }
    for (const c of clients) send(c.ws, data)
  }, 120)
  const heartbeat = setInterval(() => {
    for (const c of clients) {
      if (!c.alive) c.ws.terminate()
      else {
        c.alive = false
        c.ws.ping()
      }
    }
  }, 20000)
  const addr = server.address()
  if (!addr || typeof addr === 'string') throw new Error('Expected TCP listener')
  return {
    port: addr.port,
    update(page: Page) {
      options.page = page
      for (const c of clients) send(c.ws, { type: 'reload' })
    },
    async close() {
      clearInterval(broadcast)
      clearInterval(heartbeat)
      for (const c of clients) c.ws.terminate()
      wss.close()
      await new Promise<void>((done) => server.close(() => done()))
    },
  }
}
