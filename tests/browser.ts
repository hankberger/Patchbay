import assert from 'node:assert/strict'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { mkdirSync, readFileSync } from 'node:fs'
import { unzipSync } from 'fflate'
import type { Page } from 'playwright'
import { browser, ready } from '../scripts/snapshot.ts'
import { scratch } from './temp.ts'
import { compile } from '../scripts/assets.ts'
import type { Source } from '../scripts/assets.ts'
import { render, shell, embed } from '../scripts/bundle.ts'
import { serve } from '../scripts/server.ts'
import { preview } from '../scripts/revision.ts'
import { trianglePair, triangleUSD, json, png } from './fixtures.ts'

const temp = scratch()
const html = await shell()
const engine = await browser()
const errors: string[] = []
if (!process.env.PATCHBAY_REPO) process.env.PATCHBAY_REPO = 'group/shared-world'
const empty: Source = new Map()
const file = await trianglePair(true, true)
const asset: Source = new Map([
  ['test.glb', file],
  ['test.json', json({ position: [100, 2, -59], credits: ['Co-author'], title: 'test layer' })],
])
const world: Source = new Map([
  ...asset,
  ['mesh.usda', triangleUSD],
  ['sky.png', png(16, 8)],
  ['view.json', json({ credits: ['Sky author'] })],
])
const save = process.env.PATCHBAY_TEST_SHOTS
if (save) mkdirSync(save, { recursive: true })
const shot = async (page: Page, id: string) => {
  if (save) await page.screenshot({ path: join(save, id + '.png') })
}
async function content(source: Source) {
  const { scene, files } = await compile(source)
  return { version: scene.version, files, html: render(html, { host: 'live', scene }) }
}
const server = await serve({ page: await content(empty), host: '127.0.0.1', port: 0 })
const url = 'http://127.0.0.1:' + server.port + '/'
const instrument = (page: Page) => {
  page.setDefaultTimeout(11000)
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text().slice(0, 500))
  })
}
const text = async (p: Page, selector: string, value: string) => {
  await p.waitForFunction(
    ([sel, want]) => document.querySelector(sel)?.textContent === want,
    [selector, value],
    { timeout: 11000 }
  )
}
const act = (p: Page, key: string) =>
  p
    .locator('[data-action="' + key + '"]')
    .first()
    .click()
async function upload(p: Page) {
  await p
    .locator('#file')
    .setInputFiles({ name: 'local-test.glb', mimeType: 'model/gltf-binary', buffer: file })
  await p.locator('input[aria-label="Position X"]').waitFor()
  await ready(p)
}
async function saveDraft(a: Page) {
  await a.getByLabel('Layer ID').fill('draft-test')
  await a.getByLabel('Credit (optional)').fill('test credit')
  await a.getByLabel('Position X').fill('34.5')
  await a.getByLabel('Position Y').fill('-32')
  await a.getByLabel('Rotation Y').fill('25')
  await a.getByLabel('Scale', { exact: true }).fill('2.25')
  await a.getByRole('button', { name: 'Frame model' }).click()
  const download = a.waitForEvent('download')
  await a.getByText('Download PR files', { exact: true }).click()
  const files = unzipSync(readFileSync(await (await download).path()))
  assert.deepEqual(Object.keys(files).sort(), ['world/draft-test.glb', 'world/draft-test.json'])
  assert.deepEqual(Buffer.from(files['world/draft-test.glb']), file)
  const built = await compile(new Map(Object.entries(files).map(([k, v]) => [k.slice(6), Buffer.from(v)])))
  assert.deepEqual(built.scene.layers[0].position?.slice(0, 2), [34.5, -32])
  assert.equal(built.scene.layers[0].rotation?.[1], 25)
  assert.equal(built.scene.layers[0].scale, 2.25)
  assert.deepEqual(built.scene.layers[0].credits, ['test credit'])
}
try {
  const a = await engine.newPage({
    viewport: { width: 1320, height: 850 },
    permissions: ['clipboard-read', 'clipboard-write'],
  })
  const b = await engine.newPage({ viewport: { width: 1080, height: 740 } })
  instrument(a)
  instrument(b)
  await a.goto(url)
  await ready(a)
  await b.goto(url)
  await ready(b)
  await text(a, '#online', '2 online')
  assert.equal(await a.locator('#count').innerText(), '0')
  assert.ok(await a.locator('#empty').isVisible())
  assert.ok(await a.locator('#guide').isVisible())
  await a.keyboard.press('g')
  assert.ok(!(await a.locator('#guide').isVisible()))
  await act(a, 'grid')
  await act(a, 'target')
  await a.getByLabel('Target X').fill('156')
  await a.getByLabel('Target Y').fill('-4')
  await a.getByText('Go to point').click()
  await text(a, '#coords', 'X156Y-4Z0')
  await act(a, 'brief')
  await a.waitForFunction(async () => (await navigator.clipboard.readText()).includes('[156, -4, 0]'))
  await act(a, 'contribute')
  const proposal = new URL((await a.getByText('Propose an idea here').getAttribute('href'))!)
  assert.equal(proposal.origin, 'https://github.com')
  assert.equal(proposal.pathname, '/' + process.env.PATCHBAY_REPO + '/issues/new')
  assert.match(proposal.searchParams.get('body')!, /156, -4, 0/)
  await act(a, 'close')
  await act(a, 'share')
  await a.waitForFunction(async () => (await navigator.clipboard.readText()).includes('#view='))
  const shared = await a.evaluate(() => navigator.clipboard.readText())
  await act(b, 'people')
  await b.getByText('Join view').click()
  await text(b, '#coords', 'X156Y-4Z0')
  await act(b, 'home')
  await text(b, '#coords', 'X0Y0Z0')
  await b.goto(shared)
  await text(b, '#coords', 'X156Y-4Z0')
  console.log('Empty world, guides, coordinate prompt, live presence and shared camera verified.')
  const requests: string[] = []
  a.on('request', (r) => {
    requests.push(r.url())
  })
  await upload(a)
  await shot(a, 'draft')
  await saveDraft(a)
  console.log(
    'Local protocols',
    requests.map((url) => new URL(url).protocol)
  )
  assert.deepEqual(
    requests.filter((url) => !url.startsWith('blob:')),
    []
  )
  assert.equal(await b.locator('#count').innerText(), '0')
  await a.getByText('Pick point').click()
  await a.mouse.click(600, 575)
  assert.ok(await a.locator('#drawer').isVisible())
  await a.getByText('Discard preview').click()
  assert.ok(await a.locator('#empty').isVisible())
  await a
    .locator('#file')
    .setInputFiles({ name: 'bad.glb', mimeType: 'model/gltf-binary', buffer: Buffer.alloc(15) })
  await a.locator('#toast').filter({ hasText: 'Expected' }).waitFor()
  assert.ok(await a.locator('#empty').isVisible())
  console.log('Private textured GLB preview, placement, validated ZIP, discard and invalid input verified.')
  await b.close()
  const newPage = await content(world)
  const loaded = a.waitForEvent('load')
  server.update(newPage)
  await loaded
  await ready(a)
  await text(a, '#count', '2')
  assert.equal(await a.locator('#guide').isVisible(), false)
  await act(a, 'layers')
  await a.getByText('test layer', { exact: true }).click()
  await a.getByText('Co-author').waitFor()
  await a.getByLabel('Animation').selectOption('-1')
  await a.getByLabel('Animation').selectOption('0')
  await a.getByText('Frame', { exact: true }).click()
  await ready(a)
  await shot(a, 'live')
  assert.equal((await fetch(url + 'content/no')).status, 404)
  assert.equal((await fetch(url + 'world/test.glb')).status, 404)
  assert.equal((await fetch(url, { method: 'POST' })).status, 405)
  await a.close()
  console.log('Live refresh, panorama, GLB, USDA, credits and animation controls verified.')
  const dir = join(temp.path, 'preview')
  await preview(dir, empty, asset)
  const offline = await engine.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' })
  instrument(offline)
  let sockets = 0
  offline.on('websocket', () => {
    sockets++
  })
  await offline.context().setOffline(true)
  await offline.goto(pathToFileURL(join(dir, 'index.html')).href)
  await ready(offline)
  await text(offline, '#count', '1')
  await shot(offline, 'after')
  const camera = await offline.locator('#coords').innerText()
  await act(offline, 'before')
  await ready(offline)
  await text(offline, '#count', '0')
  assert.equal(await offline.locator('#coords').innerText(), camera)
  assert.ok(await offline.locator('#reviewNote').isVisible())
  await shot(offline, 'before')
  await act(offline, 'changes')
  await offline.getByText('world/test.glb', { exact: true }).click()
  await ready(offline)
  await text(offline, '#count', '1')
  assert.equal(sockets, 0)
  await offline.close()
  const mobile = await engine.newPage({
    viewport: { width: 365, height: 780 },
    isMobile: true,
    hasTouch: true,
  })
  instrument(mobile)
  const { scene, files } = await compile(empty)
  await mobile.context().setOffline(true)
  await mobile.setContent(render(html, { scene, host: 'offline', files: embed(files) }))
  await ready(mobile)
  await mobile.getByText('How to contribute').tap()
  await mobile.getByLabel('Agent prompt').waitFor()
  await mobile.getByLabel('Close', { exact: true }).tap()
  await upload(mobile)
  await shot(mobile, 'mobile-draft')
  await mobile.getByText('Discard preview').tap()
  await mobile.locator('#empty').waitFor()
  await mobile.close()
  console.log('Offline before/after review, identical camera, no socket and mobile preview verified.')
  assert.deepEqual(errors, [])
} finally {
  await engine.close()
  await server.close()
  temp.cleanup()
  if (errors.length) console.error(errors)
}
