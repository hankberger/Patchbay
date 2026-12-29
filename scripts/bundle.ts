import { build } from 'esbuild'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import type { World } from '../src/world.ts'

export async function shell() {
  const template = readFileSync('src/index.html', 'utf8')
  const result = await build({
    entryPoints: ['src/main.ts', 'src/ui.css'],
    bundle: true,
    minify: true,
    outdir: 'dist',
    write: false,
    target: 'es2022',
    legalComments: 'inline',
    format: 'iife',
    charset: 'utf8',
  })
  const file = (suffix: string) => result.outputFiles.find((f) => f.path.endsWith(suffix))!.text
  return template
    .replace('<!-- THIRD-PARTY NOTICES -->', () => readFileSync('docs/notices.md', 'utf8'))
    .replace('/* BUNDLE CSS */', () => file('ui.css'))
    .replace('/* BUNDLE JS */', () => file('main.js'))
}
export function repositoryUrl(slug = process.env.PATCHBAY_REPO) {
  if (!slug) return undefined
  if (!/^[a-zA-Z0-9][a-zA-Z0-9-]*\/[a-zA-Z0-9_][a-zA-Z0-9_.-]*$/.test(slug))
    throw new Error('PATCHBAY_REPO must be a GitHub owner/repository pair.')
  return 'https://github.com/' + slug
}
export function render(template: string, world: World) {
  const json = JSON.stringify({ ...world, repository: repositoryUrl() }).replaceAll('<', '\\u003c')
  return template.replace('<!-- WORLD DATA -->', () => json)
}
export function embed(...sources: Map<string, Buffer>[]) {
  const entries = new Map(sources.flatMap((s) => [...s]))
  return Object.fromEntries(Array.from(entries, ([key, value]) => [key, value.toString('base64')]))
}
export async function writePage(world: World, destination = 'dist/index.html') {
  mkdirSync(dirname(destination), { recursive: true })
  writeFileSync(destination, render(await shell(), world))
  console.log('Wrote ' + destination)
}
