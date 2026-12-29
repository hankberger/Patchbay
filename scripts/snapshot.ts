import { existsSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { chromium } from 'playwright'
import type { Browser, Page } from 'playwright'

export async function browser(): Promise<Browser> {
  const args = ['--enable-unsafe-swiftshader']
  const binary = process.env.PATCHBAY_CHROME
  if (binary) return chromium.launch({ executablePath: binary, args })
  const order = existsSync(chromium.executablePath())
    ? [undefined, 'chrome', 'msedge']
    : ['chrome', 'msedge', undefined]
  for (const channel of order) {
    try {
      return await chromium.launch({ channel, args })
    } catch {
      /* Try the next installed browser. */
    }
  }
  throw new Error(
    'No compatible browser found. Run npx playwright install chromium, or set PATCHBAY_CHROME to a Chromium executable.'
  )
}

export async function ready(page: Page) {
  await page.locator('body[data-ready=yes], body[data-ready=error]').waitFor({ timeout: 45000 })
  if ((await page.locator('body').getAttribute('data-ready')) === 'error')
    throw new Error(await page.locator('#failure').innerText())
  await page.evaluate(async () => {
    await document.fonts.ready
  })
  // Leave a frame for ResizeObserver, font metrics, GL submission and control updates.
  await page.evaluate(
    () =>
      new Promise<void>((done) =>
        requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(() => done())))
      )
  )
}
export async function photograph(file: string, output: string, review = false) {
  const b = await browser()
  const errors: string[] = []
  try {
    const page = await b.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' })
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text())
    })
    // The self-contained artifact should also work with no network available.
    await page.context().setOffline(true)
    await page.goto(pathToFileURL(file).href)
    await ready(page)
    mkdirSync(dirname(output), { recursive: true })
    await page.screenshot({ path: output })
    if (review) {
      await page.locator('[data-action=before]').click()
      await ready(page)
      await page.screenshot({ path: join(dirname(output), 'before.png') })
    }
    if (errors.length) throw new Error(errors.join('\n'))
    console.log('Saved ' + output)
  } finally {
    await b.close()
  }
}
