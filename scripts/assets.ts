import { lstatSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { Worker } from 'node:worker_threads'
import { z } from 'zod'
import { validateBytes } from 'gltf-validator'
import { blankStats, budget, imageSize, inspectGLB } from '../src/glb.ts'
import { limit, validId, validPose } from '../src/world.ts'
import { openingBudget } from '../src/visibility.ts'
import { spatialInfo } from './bounds.ts'
import type { Layer, SceneData, Stats, ViewSettings } from '../src/world.ts'

const n = z.number().min(-10000000).max(10000000)
const vec = z.tuple([n, n, n])
const plain = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .regex(/^[^<>\p{Cc}\p{Cs}\p{Zl}\p{Zp}]+$/u, 'Use one line of plain text')
const attribution = {
  credits: z.array(plain(100)).max(64).optional(),
  license: plain(200).optional(),
}
export const metadata = z.strictObject({
  title: plain(120).optional(),
  description: plain(1000).optional(),
  ...attribution,
  position: vec.optional(),
  rotation: vec.optional(),
  scale: z.number().positive().max(1000000).optional(),
})
const light = z.number().min(0).max(100).optional()
export const settings = z.strictObject({
  ...attribution,
  camera: z
    .strictObject({ eye: vec, target: vec })
    .refine(validPose, 'Camera eye and target must differ')
    .optional(),
  background: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/)
    .optional(),
  ambient: light,
  key: light,
  skyIntensity: light,
})
export type Source = Map<string, Buffer>
export type Compiled = {
  scene: SceneData
  files: Map<string, Buffer>
  stats: Stats
  opening: ReturnType<typeof openingBudget>
  compiledBytes: number
}
const hash = (x: Buffer | string) => createHash('sha256').update(x).digest('hex')
const text = (b: Buffer) => new TextDecoder('utf8', { fatal: true }).decode(b)

export function fileLimit(file: string) {
  if (file === '.gitkeep') return 0
  if (file === 'view.json') return limit.json
  if (file === 'sky.jpg' || file === 'sky.png') return limit.sky
  const match = /^([a-z0-9_-]+)\.(glb|usda|json)$/.exec(file)
  if (!match || !validId(match[1]))
    throw new Error(
      'Unexpected path in world/: ' + file + '. Use a lowercase ID followed by .glb, .usda or .json.'
    )
  return limit[match[2] as 'glb' | 'usda' | 'json']
}
export function checkFile(file: string, size: number) {
  const max = fileLimit(file)
  if (!Number.isSafeInteger(size) || size < 0 || size > max)
    throw new Error(file + ' exceeds ' + max + ' bytes')
}
export function readSource(dir = 'world') {
  const files: Source = new Map()
  if (!lstatSync(dir).isDirectory()) throw new Error('Expected a regular world directory')
  let total = 0
  for (const file of readdirSync(dir).sort()) {
    const path = join(dir, file),
      stat = lstatSync(path)
    if (!stat.isFile()) throw new Error('Expected a regular file: ' + file)
    checkFile(file, stat.size)
    if ((total += stat.size) > limit.total) throw new Error('World files exceed 96 MiB')
    files.set(file, readFileSync(path))
  }
  return files
}

async function fromUsd(raw: string) {
  return new Promise<Buffer>((resolve, reject) => {
    const worker = new Worker(new URL('./usda-worker.ts', import.meta.url), {
      workerData: raw,
      execArgv: [],
      resourceLimits: { maxOldGenerationSizeMb: 256, stackSizeMb: 4 },
    })
    const timer = setTimeout(() => {
      reject(new Error('USD conversion timeout'))
      void worker.terminate()
    }, 12000)
    worker.once('error', reject)
    worker.once('message', (b: Uint8Array) => {
      resolve(Buffer.from(b))
      void worker.terminate()
    })
    worker.once('exit', (code) => {
      clearTimeout(timer)
      reject(new Error('USD conversion exited with status ' + code))
    })
  })
}

export async function validateModel(bytes: Buffer) {
  const { stats, json } = inspectGLB(bytes)
  const { issues } = await validateBytes(new Uint8Array(bytes), { format: 'glb', maxIssues: 128 })
  if (issues.numErrors || issues.truncated) {
    const message = issues.messages
      .filter((m) => m.severity === 0)
      .slice(0, 4)
      .map((m) => (m.pointer ?? 'GLB') + ' ' + m.message)
      .join('\n')
    throw new Error(message || 'Too many validation messages to complete model validation')
  }
  return { stats, json }
}
export async function compile(source: Source): Promise<Compiled> {
  const layers: Layer[] = [],
    files = new Map<string, Buffer>(),
    stats = blankStats()
  let total = 0,
    sky: string | undefined,
    skyPixels = 0,
    view: ViewSettings = {}
  const manifest: string[][] = []
  const names = [...source.keys()].sort()
  if (names.filter((file) => /\.(usda|glb)$/.test(file)).length > limit.layers)
    throw new Error('World exceeds ' + limit.layers + ' layers')
  const store = (b: Buffer) => {
    const key = hash(b)
    if (!files.has(key)) {
      compiledBytes += b.length
      if (compiledBytes > limit.total) throw new Error('Compiled scene exceeds 96 MiB')
      files.set(key, b)
    }
    return key
  }
  let compiledBytes = 0
  for (const file of names) {
    const raw = source.get(file)!
    checkFile(file, raw.length)
    if (file === '.gitkeep') continue
    manifest.push([file, hash(raw)])
    if ((total += raw.length) > limit.total) throw new Error('World files exceed 96 MiB')
    try {
      if (file === 'view.json') {
        view = settings.parse(JSON.parse(text(raw)))
        continue
      }
      if (file === 'sky.jpg' || file === 'sky.png') {
        if (sky) throw new Error('Supply one panorama')
        const { w, h, pixels } = imageSize(raw, file.endsWith('jpg') ? 'image/jpeg' : 'image/png')
        if (w !== 2 * h) throw new Error('Use a 2:1 equirectangular panorama')
        sky = store(raw)
        skyPixels = pixels
        stats.pixels += pixels
        budget(stats)
        continue
      }
      const [id, ext] = file.split('.')
      if (ext === 'json') {
        if (!source.has(id + '.glb') && !source.has(id + '.usda'))
          throw new Error('Metadata has no matching model')
        continue
      }
      if (ext === 'usda' && source.has(id + '.glb')) throw new Error('Choose a unique ID per layer')
      const sidecar = source.get(id + '.json')
      const meta = sidecar ? metadata.parse(JSON.parse(text(sidecar))) : {}
      const bytes = ext === 'usda' ? await fromUsd(text(raw)) : raw
      const { stats: metrics, json } = await validateModel(bytes)
      for (const k of Object.keys(stats) as (keyof Stats)[]) stats[k] += metrics[k]
      budget(stats)
      layers.push({
        id,
        source: ext as Layer['source'],
        file: store(bytes),
        stats: metrics,
        bytes: bytes.length,
        ...meta,
        ...spatialInfo(json, metrics, meta),
      })
    } catch (e) {
      throw new Error('world/' + file + ': ' + (e as Error).message)
    }
  }
  const scene = { layers, view, sky, version: hash(JSON.stringify(manifest)).slice(0, 12) }
  return {
    scene,
    files,
    stats,
    compiledBytes,
    opening: openingBudget(scene, sky ? files.get(sky)!.length : 0, skyPixels),
  }
}
export const readWorld = (dir = 'world') => compile(readSource(dir))
export function report({ scene, stats, opening, compiledBytes }: Compiled) {
  for (const a of scene.layers)
    console.log(
      [
        a.id + '.' + a.source,
        a.title,
        a.credits?.join(', '),
        'at [' + (a.position ?? [0, 0, 0]).join(', ') + ']',
        a.stats.triangles + ' triangles',
      ]
        .filter(Boolean)
        .join('  ')
    )
  if (scene.sky) console.log('Environment panorama')
  if (Object.keys(scene.view).length) console.log('View settings', JSON.stringify(scene.view))
  console.log(
    'Initial assets · ' +
      opening.requests +
      ' requests · ' +
      opening.bytes +
      ' bytes / ' +
      compiledBytes +
      ' bytes total'
  )
  console.log(
    'Patchbay ' +
      scene.version +
      ' · ' +
      scene.layers.length +
      ' layers · ' +
      stats.triangles +
      ' triangles · ' +
      stats.draws +
      ' draw calls'
  )
}
