import { createHash } from 'node:crypto'
import { lstatSync, mkdirSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { World } from '../src/world.ts'
import type { Compiled } from './assets.ts'
import { render, shell } from './bundle.ts'

/** Only the current revision belongs in the public directory. No review or source files. */
export async function writeWeb(world: Compiled, dir = 'dist/web') {
  const html = render(await shell(), { host: 'static', scene: world.scene })
  writeChunks(dir, html, world.files)
  console.log('Web build · ' + world.scene.version + ' · ' + world.files.size + ' assets in ' + dir)
}

export function writeChunks(
  dir: string,
  html: string,
  files: Map<string, Buffer>,
  extra: Record<string, string> = {}
) {
  const content = join(dir, 'content')
  for (const path of [dir, content]) {
    mkdirSync(path, { recursive: true })
    if (!lstatSync(path).isDirectory()) throw new Error('Use a regular build directory')
  }
  for (const name of readdirSync(dir)) {
    if (name === 'content') continue
    if ((name !== 'index.html' && !Object.hasOwn(extra, name)) || !lstatSync(join(dir, name)).isFile())
      throw new Error('Unexpected path in web build: ' + name)
  }
  for (const key of readdirSync(content)) {
    const file = join(content, key)
    if (!/^[a-f0-9]{64}$/.test(key) || !lstatSync(file).isFile())
      throw new Error('Unexpected path in web content: ' + key)
    if (!files.has(key)) unlinkSync(file)
  }
  for (const [key, bytes] of files) writeFileSync(join(content, key), bytes)
  for (const [key, value] of Object.entries(extra)) writeFileSync(join(dir, key), value)
  writeFileSync(join(dir, 'index.html'), html)
}

export function readWeb(dir: string) {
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
  return { html, data, files, manifest: match[1] }
}
