export type Vec = [number, number, number]
export type CameraPose = { eye: Vec; target: Vec }
export type Placement = { position?: Vec; rotation?: Vec; scale?: number }
export type Metadata = Placement & {
  title?: string
  credits?: string[]
  description?: string
  license?: string
}
export type ViewSettings = {
  camera?: CameraPose
  background?: string
  ambient?: number
  key?: number
  skyIntensity?: number
  credits?: string[]
  license?: string
}
export type Stats = {
  triangles: number
  draws: number
  pixels: number
  vertices: number
  lights: number
  clips: number
}
export type Layer = Metadata & {
  id: string
  source: 'glb' | 'usda'
  file: string
  bytes: number
  stats: Stats
  bounds?: [Vec, Vec]
  resident?: true
}
export type SceneData = { layers: Layer[]; view: ViewSettings; sky?: string; version: string }
export type Change = { path: string; kind: 'added' | 'changed' | 'removed' }
export type World = {
  host: 'live' | 'static' | 'offline' | 'review'
  scene: SceneData
  before?: SceneData
  changes?: Change[]
  focus?: string
  files?: Record<string, string>
  repository?: string
}
export type Visitor = { id: number; camera?: CameraPose }
export const MB = 1024 * 1024
export const limit = {
  glb: 4 * MB,
  usda: 4 * MB,
  sky: 4 * MB,
  json: 16 * 1024,
  total: 96 * MB,
  layers: 256,
  triangles: 2000000,
  draws: 2500,
  vertices: 4000000,
  pixels: 64 * MB,
  lights: 32,
}
// Applies to the opening view, including the panorama. A content hash transfers
// once but each placement still has its own drawing and decoding cost.
export const openingLimit = {
  bytes: 12 * MB,
  requests: 32,
  draws: 600,
  vertices: 1000000,
  triangles: 500000,
  pixels: 16 * MB,
  lights: 12,
}
export const validId = (id: string) =>
  /^[a-z0-9][a-z0-9_-]{0,79}$/.test(id) && !/^(view|sky|con|prn|aux|nul|com\d|lpt\d)$/.test(id)
export const slugify = (s: string) =>
  s
    .replace(/\.[^.]+$/, '')
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^[-_]+|[-_]+$/g, '')
    .slice(0, 80)
export const round = (n: number) => +n.toFixed(4)
export function validVec(x: unknown): x is Vec {
  return Array.isArray(x) && x.length === 3 && x.every((n) => Number.isFinite(n) && Math.abs(n) <= 10000000)
}
export function validPose(x: unknown): x is CameraPose {
  if (
    !x ||
    typeof x !== 'object' ||
    !('eye' in x) ||
    !('target' in x) ||
    !validVec(x.eye) ||
    !validVec(x.target)
  )
    return false
  return x.eye.some((n, i) => Math.abs(n - (x.target as Vec)[i]) > 0.00001)
}
export function brief(repo?: string, point?: Vec, id?: string) {
  return [
    'Work in my fork of ' +
      (repo ?? 'the Patchbay repository') +
      '. Read AGENTS.md, then inspect the scene with npm run world -- list.',
    'Build my idea for the shared world. If I haven’t described it yet, ask me what I want to create. Let my idea set the style and scope.',
    point
      ? 'The point I was looking at is [' +
        point.map(round).join(', ') +
        '] in world metres, Y up. You can build anywhere.'
      : '',
    id ? 'The selected layer ID is ' + id + '.' : '',
    'Inspect nearby work and preserve existing credits. Write the scene in USDA or generate a GLB with code using scripts/author.ts. Handle placement and any requested environment changes. Keep the PR limited to world/.',
    'Use npm run world -- preview to iterate. Commit the world changes locally and run npm run contribute -- prepare. Show me the local before and after, credits, and the proposed PR against main. Only publish with my approval.',
    'Once I approve that exact preview, run npm run contribute -- submit --approved <preview-id> to push and open the PR. Report the link and check the result. Never send a revised change without showing it to me again.',
  ]
    .filter(Boolean)
    .join('\n')
}
