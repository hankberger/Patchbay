import assert from 'node:assert/strict'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { mkdirSync } from 'node:fs'
import type { Page } from 'playwright'
import { browser, ready } from '../scripts/snapshot.ts'
import { scratch } from './temp.ts'
import { compile } from '../scripts/assets.ts'
import type { Source } from '../scripts/assets.ts'
import { render, shell, embed } from '../scripts/bundle.ts'
import { serve } from '../scripts/server.ts'
import { preview } from '../scripts/revision.ts'
import { writeWeb } from '../scripts/web.ts'
import { checkWeb } from '../scripts/check-web.ts'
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
async function expectViewerOnly(page: Page) {
  assert.equal(await page.locator('input[type=file], [data-action=file], #draftChip, #drop').count(), 0)
  assert.equal(
    await page.getByRole('button', { name: /open glb|pick point|download pr files/i }).count(),
    0
  )
  assert.equal(await page.locator('a[href*="/issues/new"]').count(), 0)
}
async function checkBrief(page: Page, reference: string) {
  const prompt = page.getByLabel('Agent prompt', { exact: true })
  const value = await prompt.inputValue()
  assert.ok(value.includes(reference))
  assert.match(value, /AGENTS\.md/)
  assert.match(value, /npm run world -- preview/)
  assert.match(value, /scripts\/author\.ts/)
  assert.match(value, /PR against main/)
  assert.match(value, /contribute -- prepare/)
  assert.match(value, /submit --approved/)
  assert.ok(await prompt.evaluate((el) => (el as HTMLTextAreaElement).readOnly))
  await expectViewerOnly(page)
  return value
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
  await expectViewerOnly(a)
  assert.deepEqual(await a.locator('#empty .actions button').allTextContents(), ['Copy agent prompt'])
  await shot(a, 'empty')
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
  const prompt = await checkBrief(a, '[156, -4, 0]')
  const clipboard = await a.evaluate(() => navigator.clipboard.readText())
  assert.equal(clipboard.replaceAll('\r\n', '\n'), prompt)
  assert.equal(
    await a.getByRole('link', { name: 'Repository' }).getAttribute('href'),
    'https://github.com/' + process.env.PATCHBAY_REPO
  )
  await shot(a, 'agent')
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
  await b.close()
  const newPage = await content(world)
  const loaded = a.waitForEvent('load')
  server.update(newPage)
  await loaded
  await ready(a)
  await text(a, '#count', '2')
  assert.equal(await a.locator('#guide').isVisible(), false)
  await a.locator('#contribute').click()
  await checkBrief(a, 'world metres')
  await act(a, 'close')
  await act(a, 'layers')
  await a.getByText('test layer', { exact: true }).click()
  await a.getByText('Co-author').waitFor()
  await expectViewerOnly(a)
  await a.locator('#drawer').getByRole('button', { name: 'Copy agent prompt' }).click()
  await a.waitForFunction(async () =>
    (await navigator.clipboard.readText()).includes('selected layer ID is test.')
  )
  const layerPrompt = await a.evaluate(() => navigator.clipboard.readText())
  // The animated layer moves along Y. Its framed target can differ from its placement.
  await act(a, 'share')
  await a.waitForFunction(async () => (await navigator.clipboard.readText()).includes('#view='))
  const viewLink = new URL(await a.evaluate(() => navigator.clipboard.readText()))
  const [x, y, z] = new URLSearchParams(viewLink.hash.slice(1)).get('view')!.split(',').slice(3).map(Number)
  assert.ok(x === 100 && y >= 2 && y <= 2.1 && z === -59)
  assert.ok(layerPrompt.includes('[' + [x, y, z].join(', ') + ']'))
  assert.doesNotMatch(layerPrompt, /Co-author|test layer/)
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
  const station = await trianglePair(true)
  const streamed = await compile(
    new Map([
      ['front.glb', station],
      ['second.glb', station],
      ['second.json', json({ position: [2, 0, 0] })],
      ['distant.usda', triangleUSD],
      ['distant.json', json({ position: [200, 0, 0], title: 'Distant layer' })],
      ['view.json', json({ camera: { eye: [0, 0, 8], target: [0, 0, 0] } })],
    ])
  )
  assert.equal(streamed.opening.requests, 1)
  assert.equal(streamed.opening.draws, 2)
  const webDir = join(temp.path, 'web')
  await writeWeb(streamed, webDir)
  await checkWeb(webDir)
  const client = await engine.newPage({ viewport: { width: 1080, height: 720 } })
  instrument(client)
  const transfers: string[] = []
  client.on('request', (req) => {
    if (req.url().includes('/content/')) transfers.push(req.url())
  })
  server.update({
    version: streamed.scene.version,
    files: streamed.files,
    html: render(html, { host: 'live', scene: streamed.scene }),
  })
  await client.goto(url)
  await ready(client)
  const initialKey = streamed.scene.layers.find((l) => l.id === 'front')!.file
  const otherKey = streamed.scene.layers.find((l) => l.id === 'distant')!.file
  assert.deepEqual(transfers, [url + 'content/' + initialKey])
  assert.match((await fetch(transfers[0])).headers.get('cache-control')!, /immutable/)
  await act(client, 'layers')
  await client.getByText('Distant layer', { exact: true }).click()
  await client.locator('#heading').getByText('Distant layer', { exact: true }).waitFor()
  assert.deepEqual(transfers, [url + 'content/' + initialKey, url + 'content/' + otherKey])
  await act(client, 'close')
  await act(client, 'home')
  await text(client, '#coords', 'X0Y0Z0')
  await client.close()
  console.log(
    'Chunked builds, one fetch for two placements and deferred loading of a third layer verified.'
  )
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
  await expectViewerOnly(offline)
  assert.equal(await offline.getByRole('button', { name: 'Copy agent prompt' }).count(), 0)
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
  await expectViewerOnly(mobile)
  await shot(mobile, 'mobile-empty')
  await mobile.getByText('How to contribute').tap()
  await checkBrief(mobile, '[0, 0, 0]')
  await shot(mobile, 'mobile-agent')
  await mobile.getByLabel('Close', { exact: true }).tap()
  assert.ok(await mobile.getByRole('button', { name: 'Copy agent prompt' }).isVisible())
  await mobile.close()
  console.log('Offline PR review, identical camera, no socket and mobile agent prompt verified.')
  assert.deepEqual(errors, [])
} finally {
  await engine.close()
  await server.close()
  temp.cleanup()
  if (errors.length) console.error(errors)
}
