import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { once } from 'node:events'
import { readdirSync, readFileSync } from 'node:fs'
import { unstable_dev } from 'wrangler'
import { WebSocket } from 'ws'
import { readWorld } from '../scripts/assets.ts'
import { browser, ready } from '../scripts/snapshot.ts'
import { writeWeb } from '../scripts/web.ts'
import { workerAssets } from '../scripts/worker-assets.ts'
import type { Visitor } from '../src/world.ts'

// PRs already produced dist/web from the proposed merge, independent of the
// trusted checkout. Never replace it with the checkout's own scene.
if (!process.argv.includes('--from-web')) await writeWeb(await readWorld())
const release = workerAssets()
const worker = await unstable_dev('worker/index.ts', {
  config: 'wrangler.jsonc',
  ip: '127.0.0.1',
  port: 0,
  inspectorPort: 0,
  persist: false,
  local: true,
  logLevel: 'warn',
  experimental: { disableExperimentalWarning: true, disableDevRegistry: true, watch: false },
})
const origin = 'http://127.0.0.1:' + worker.port
const live = origin.replace('http:', 'ws:') + '/live'
const get = (path: string) => fetch(origin + path, { signal: AbortSignal.timeout(10000) })
const sockets: WebSocket[] = []
function connect(from = origin) {
  const client = new WebSocket(live, { origin: from, handshakeTimeout: 8000 })
  sockets.push(client)
  return client
}

type Update = { type: string; version?: string; id?: number; people: Visitor[] }
async function update(socket: WebSocket, matches: (data: Update) => boolean) {
  const signal = AbortSignal.timeout(10000)
  for (;;) {
    const [raw] = await once(socket, 'message', { signal })
    const message = JSON.parse(raw.toString()) as Update
    if (matches(message)) return message
  }
}

try {
  const health = await get('/healthz')
  assert.equal(health.status, 200)
  assert.equal(health.headers.get('cache-control'), 'no-store')
  assert.deepEqual(await health.json(), { app: 'Patchbay', protocol: 2, ...release, visitors: 0 })
  const index = await get('/')
  assert.equal(index.status, 200)
  assert.match(index.headers.get('content-security-policy') ?? '', /frame-ancestors 'none'/)
  assert.equal(await index.text(), readFileSync('dist/worker/index.html', 'utf8'))
  for (const path of [
    '/missing',
    '/_headers',
    '/index.ts',
    '/worker/index.ts',
    '/.git/config',
    '/wrangler.jsonc',
    '/review/index.html',
    '/content/missing',
  ]) {
    assert.equal((await get(path)).status, 404, path)
  }
  assert.equal((await get('/live')).status, 426)
  assert.equal((await fetch(origin + '/healthz', { method: 'POST' })).status, 405)
  const blocked = connect('https://different.example')
  const [, denied] = await once(blocked, 'unexpected-response', { signal: AbortSignal.timeout(10000) })
  assert.equal(denied.statusCode, 403)
  denied.resume()
  blocked.on('error', () => {})
  blocked.terminate()
  const first = connect()
  const hello = await update(first, (m) => m.type === 'hello')
  assert.equal(hello.version, release.version)
  assert.ok(hello.id)
  const second = connect()
  const joined = await update(second, (m) => m.type === 'hello')
  assert.equal(joined.people.length, 2)
  assert.notEqual(joined.id, hello.id)
  const pose = { eye: [0, 5, 12], target: [1, 0, 0] }
  const received = update(second, (m) => m.people.some((p) => p.id === hello.id && p.camera))
  first.send(JSON.stringify({ ...pose, extra: 'discard' }))
  assert.deepEqual((await received).people.find((p) => p.id === hello.id)?.camera, pose)
  const departed = update(first, (m) => m.people.length === 1)
  const close = once(second, 'close', { signal: AbortSignal.timeout(10000) })
  second.send('x'.repeat(513))
  assert.equal((await close)[0], 1008)
  assert.equal((await departed).people[0].id, hello.id)

  const engine = await browser()
  try {
    const page = await engine.newPage({ viewport: { width: 1060, height: 720 } })
    const errors: string[] = []
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text())
    })
    await page.goto(origin)
    await ready(page)
    await page.getByText('2 online', { exact: true }).waitFor({ timeout: 12000 })
    const keys = readdirSync('dist/worker/content')
    assert.equal(keys.length, release.assets)
    for (const key of keys) {
      const file = await get('/content/' + key)
      assert.equal(file.status, 200)
      assert.match(file.headers.get('cache-control') ?? '', /immutable/)
      assert.equal(
        createHash('sha256')
          .update(new Uint8Array(await file.arrayBuffer()))
          .digest('hex'),
        key
      )
    }
    first.close()
    await page.getByText('1 online', { exact: true }).waitFor({ timeout: 12000 })
    assert.deepEqual(errors, [])
    console.log(
      'Worker verified · ' +
        release.version +
        ' · ' +
        keys.length +
        ' assets · live camera, disconnect and route checks passed'
    )
  } finally {
    await engine.close()
  }
} finally {
  for (const s of sockets) if (s.readyState === WebSocket.OPEN) s.terminate()
  await worker.stop()
}
