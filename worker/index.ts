import { DurableObject } from 'cloudflare:workers'
import { validPose } from '../src/world.ts'
import type { Visitor } from '../src/world.ts'

type Release = { version: string; assets: number; revision: string }
type Session = { person: Visitor; start: number; received: number; last: number }

const noStore = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }

export default {
  async fetch(request, env) {
    const url = new URL(request.url)
    if (request.method !== 'GET' && request.method !== 'HEAD')
      return new Response('Method not allowed', { status: 405, headers: { Allow: 'GET, HEAD' } })
    if (url.pathname === '/favicon.ico') return new Response(null, { status: 204 })
    if (url.pathname !== '/live' && url.pathname !== '/healthz')
      return new Response('Not found', { status: 404 })
    if (url.pathname === '/live') {
      if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket')
        return new Response('Expected a WebSocket', { status: 426 })
      if (request.headers.get('Origin') !== url.origin || url.search)
        return new Response('Forbidden', { status: 403 })
    }
    // The binding serves the same deployment as this Worker, even during rollout.
    const meta = await env.ASSETS.fetch(new URL('/revision.json', url))
    if (!meta.ok) return new Response('Missing scene metadata', { status: 503, headers: noStore })
    const release = await meta.json<Release>()
    const room = env.PRESENCE.getByName('scene-' + release.version)
    if (url.pathname === '/healthz') {
      return Response.json(
        { app: 'Patchbay', protocol: 2, ...release, visitors: await room.count() },
        { headers: noStore }
      )
    }
    return room.fetch('https://presence.internal/' + release.version, { headers: { Upgrade: 'websocket' } })
  },
} satisfies ExportedHandler<Env>

/** One anonymous visitor room per scene. No client can write the shared world. */
export class Presence extends DurableObject<Env> {
  private pending = false

  private sockets() {
    return this.ctx.getWebSockets().filter((socket) => socket.readyState === WebSocket.OPEN)
  }

  count() {
    return this.sockets().length
  }

  private people(sockets: WebSocket[]) {
    return sockets.map((socket) => (socket.deserializeAttachment() as Session).person)
  }

  async fetch(request: Request) {
    const sockets = this.sockets()
    if (sockets.length >= 40) return new Response('Room full', { status: 503 })
    const people = this.people(sockets)
    const ids = new Set(people.map((person) => person.id))
    let id: number
    do {
      id = crypto.getRandomValues(new Uint32Array(1))[0]
    } while (!id || ids.has(id))
    const [client, server] = Object.values(new WebSocketPair())
    this.ctx.acceptWebSocket(server)
    const person = { id }
    server.serializeAttachment({ person, start: Date.now(), received: 0, last: 0 } satisfies Session)
    const version = new URL(request.url).pathname.slice(1)
    server.send(JSON.stringify({ type: 'hello', id, version, people: [...people, person] }))
    this.changed()
    return new Response(null, { status: 101, webSocket: client })
  }

  webSocketMessage(socket: WebSocket, raw: string | ArrayBuffer) {
    if (typeof raw !== 'string' || raw.length > 512 || new TextEncoder().encode(raw).length > 512) {
      socket.close(1008, 'Expected a small camera pose')
      return
    }
    const session = socket.deserializeAttachment() as Session
    const now = Date.now()
    if (now - session.start >= 1000) {
      session.start = now
      session.received = 0
    }
    if (++session.received > 40) {
      socket.close(1008, 'Too many messages')
      return
    }
    if (now - session.last >= 60) {
      let pose: unknown
      try {
        pose = JSON.parse(raw)
      } catch {
        // Count malformed packets too. Never broadcast a user-supplied object.
      }
      if (validPose(pose)) {
        session.person.camera = { eye: pose.eye, target: pose.target }
        session.last = now
        this.changed()
      }
    }
    // Attachments survive hibernation and disappear with the connection.
    socket.serializeAttachment(session)
  }

  webSocketClose() {
    this.changed()
  }

  webSocketError() {
    this.changed()
  }

  private changed() {
    if (this.pending) return
    this.pending = true
    // Batch motion without an always-running timer. Idle rooms can hibernate.
    setTimeout(() => {
      this.pending = false
      const sockets = this.sockets()
      const data = JSON.stringify({ type: 'people', people: this.people(sockets) })
      for (const socket of sockets) {
        try {
          socket.send(data)
        } catch {
          // A visitor may have disconnected since the snapshot.
        }
      }
    }, 120)
  }
}
