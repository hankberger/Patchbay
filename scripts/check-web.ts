import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { openingLimit } from '../src/world.ts'
import type { World } from '../src/world.ts'
import { browser, ready } from './snapshot.ts'
import { serve } from './server.ts'

// Run against the actual deployable bytes, including the subpath-relative content URLs.
export async function checkWeb(dir: string) {
  const html = readFileSync(join(dir, 'index.html'), 'utf8')
  const match = /<script type="application\/json" id="data">(.+?)<\/script>/s.exec(html)
  if (!match) throw new Error('No web manifest')
  const data = JSON.parse(match[1]) as World
  if (data.host !== 'static' || data.files) throw new Error('Expected a chunked static build')
  const files = new Map<string, Buffer>()
  for (const id of readdirSync(join(dir, 'content'))) {
    const b = readFileSync(join(dir, 'content', id))
    if (createHash('sha256').update(b).digest('hex') !== id) throw new Error('Asset digest mismatch')
    files.set(id, b)
  }
  const keys = new Set(data.scene.layers.map((l) => l.file))
  if (data.scene.sky) keys.add(data.scene.sky)
  if (keys.size !== files.size || [...keys].some((key) => !files.has(key)))
    throw new Error('Incomplete web build')
  const server = await serve({
    host: '127.0.0.1',
    port: 0,
    page: { html, files, version: data.scene.version },
  })
  const url = 'http://127.0.0.1:' + server.port + '/'
  try {
    const engine = await browser()
    try {
      for (const [width, height] of [
        [1440, 900],
        [390, 844],
      ]) {
        const page = await engine.newPage({
          viewport: { width, height },
          isMobile: width < 500,
          hasTouch: width < 500,
        })
        const problems: string[] = []
        const requests = new Set<string>()
        page.on('pageerror', (e) => problems.push(e.message))
        page.on('console', (m) => {
          if (m.type() === 'error') problems.push(m.text())
        })
        page.on('websocket', () => problems.push('Static build attempted a socket'))
        await page.route('**/*', (route) => {
          const request = route.request().url()
          if (!request.startsWith(url + 'world/')) {
            problems.push('Unexpected request: ' + request.slice(0, 130))
            return route.abort()
          }
          const path = request.slice((url + 'world/').length)
          if (path.startsWith('content/')) requests.add(path.slice(8))
          return route.continue({ url: url + path })
        })
        await page.goto(url + 'world/')
        await ready(page)
        const bytes = [...requests].reduce((n, k) => n + files.get(k)!.length, 0)
        if (requests.size > openingLimit.requests || bytes > openingLimit.bytes)
          throw new Error('Opening transfer budget exceeded')
        if ((await page.locator('#count').innerText()) !== String(data.scene.layers.length))
          throw new Error('Incomplete layer list')
        if (
          !(await page.locator('#space').evaluate((c) => {
            const gl = (c as HTMLCanvasElement).getContext('webgl2')
            return gl && !gl.isContextLost() && gl.getError() === gl.NO_ERROR && gl.drawingBufferWidth > 0
          }))
        )
          throw new Error('WebGL did not render a healthy frame')
        if (problems.length) throw new Error(problems.join('\n'))
        console.log(
          'WebGL ' +
            width +
            ' × ' +
            height +
            ' · ' +
            requests.size +
            ' initial assets · ' +
            bytes +
            ' bytes'
        )
        await page.close()
      }
    } finally {
      await engine.close()
    }
  } finally {
    await server.close()
  }
}
