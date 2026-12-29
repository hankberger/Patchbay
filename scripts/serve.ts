import { watch } from 'node:fs'
import { shell, render } from './bundle.ts'
import { readWorld } from './assets.ts'
import { serve } from './server.ts'

const host = process.env.HOST || '127.0.0.1'
const port = Number(process.env.PORT ?? 4173)
const focus = process.argv.slice(2).find((arg) => !arg.startsWith('--'))
async function build() {
  const { scene, files } = await readWorld()
  const html = render(await shell(), { host: 'live', scene, focus })
  return { html, version: scene.version, files }
}
const live = await serve({ host, port, page: await build() })
console.log('Patchbay is open at http://' + host + ':' + live.port + '/')
if (process.argv.includes('--watch')) {
  let timer: NodeJS.Timeout,
    sequence = 0
  const rebuild = () => {
    clearTimeout(timer)
    const current = ++sequence
    timer = setTimeout(async () => {
      try {
        const page = await build()
        if (sequence === current) {
          live.update(page)
          console.log('Loaded ' + page.version)
        }
      } catch (e) {
        console.error('Keeping the last valid world.', (e as Error).message)
      }
    }, 250)
  }
  for (const path of ['world', 'src']) watch(path, rebuild)
  console.log('Watching world/ and src/ for edits.')
}
for (const sig of ['SIGINT', 'SIGTERM'])
  process.once(sig, async () => {
    await live.close()
    process.exit(0)
  })
