import { lstatSync, mkdirSync, readdirSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Compiled } from './assets.ts'
import { render, shell } from './bundle.ts'

/** Only the current revision belongs in the public directory. No review or source files. */
export async function writeWeb(world: Compiled, dir = 'dist/web') {
  const content = join(dir, 'content')
  for (const path of [dir, content]) {
    mkdirSync(path, { recursive: true })
    if (!lstatSync(path).isDirectory()) throw new Error('Use a regular build directory')
  }
  for (const name of readdirSync(dir)) {
    if (name === 'content') continue
    if (name !== 'index.html' || !lstatSync(join(dir, name)).isFile())
      throw new Error('Unexpected path in web build: ' + name)
  }
  for (const key of readdirSync(content)) {
    const file = join(content, key)
    if (!/^[a-f0-9]{64}$/.test(key) || !lstatSync(file).isFile())
      throw new Error('Unexpected path in web content: ' + key)
    if (!world.files.has(key)) unlinkSync(file)
  }
  const html = render(await shell(), { host: 'static', scene: world.scene })
  for (const [key, bytes] of world.files) writeFileSync(join(content, key), bytes)
  writeFileSync(join(dir, 'index.html'), html)
  console.log('Web build · ' + world.scene.version + ' · ' + world.files.size + ' assets in ' + dir)
}
