import { readFileSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'

const url = new URL(process.env.PATCHBAY_URL!)
if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/')
  throw new Error('Set PATCHBAY_URL to the HTTPS origin of the Worker.')
const expected = JSON.parse(readFileSync('dist/worker/revision.json', 'utf8'))
const page = readFileSync('dist/worker/index.html')
if (process.env.GITHUB_SHA && expected.revision !== process.env.GITHUB_SHA)
  throw new Error('Artifact does not match the workflow revision')

async function verify() {
  const get = (path: string) =>
    fetch(new URL(path, url), {
      signal: AbortSignal.timeout(12000),
      redirect: 'error',
      headers: { 'Cache-Control': 'no-cache' },
    })
  const health = await get('/healthz')
  if (!health.ok) throw new Error('Health returned HTTP ' + health.status)
  const live = await health.json()
  if (
    live.app !== 'Patchbay' ||
    live.protocol !== 2 ||
    live.version !== expected.version ||
    live.revision !== expected.revision ||
    live.assets !== expected.assets ||
    !Number.isInteger(live.visitors)
  )
    throw new Error('The Worker is not yet serving the expected revision')
  const index = await get('/')
  if (!index.ok || !page.equals(Buffer.from(await index.arrayBuffer())))
    throw new Error('The public viewer differs from the tested build')
}

for (let attempt = 0; ; attempt++) {
  try {
    await verify()
    console.log('Published ' + expected.revision + ' at ' + url.origin)
    break
  } catch (e) {
    if (attempt >= 59) throw e
    console.warn((e as Error).message)
    await delay(5000)
  }
}
