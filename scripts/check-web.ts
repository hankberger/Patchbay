import { openingLimit } from '../src/world.ts'
import { readWeb } from './web.ts'
import { browser, ready } from './snapshot.ts'
import { serve } from './server.ts'

// Run against the actual deployable bytes, including the subpath-relative content URLs.
export async function checkWeb(dir: string) {
  const { html, data, files } = readWeb(dir)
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
