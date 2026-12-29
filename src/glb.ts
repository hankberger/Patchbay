import { limit, MB } from './world.ts'
import type { Stats } from './world.ts'

const decoder = new TextDecoder('utf8', { fatal: true })
function count(value: unknown, max: number) {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0 || value > max)
    throw new Error('Invalid or oversized binary range')
  return value
}
const tag = (buf: Uint8Array, from: number, len: number) =>
  String.fromCharCode(...buf.subarray(from, from + len))

// Inspect dimensions before asking a browser to allocate decoded image memory.
export function imageSize(data: Uint8Array, mime: string) {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength)
  let w = 0,
    h = 0
  if (
    mime === 'image/png' &&
    view.getUint32(0) === 0x89504e47 &&
    view.getUint32(4) === 0x0d0a1a0a &&
    tag(data, 12, 4) === 'IHDR'
  ) {
    w = view.getUint32(16)
    h = view.getUint32(20)
  } else if (mime === 'image/jpeg' && view.getUint16(0) === 0xffd8) {
    let offset = 2
    while (offset + 8 < data.length) {
      if (data[offset++] !== 0xff) break
      while (data[offset] === 0xff) offset++
      const marker = data[offset++]
      if (marker === 0xda || marker === 0xd9) break
      if ([0xc0, 0xc1, 0xc2].includes(marker)) {
        h = view.getUint16(offset + 3)
        w = view.getUint16(offset + 5)
        break
      }
      const length = view.getUint16(offset)
      if (length < 2) break
      offset += length
    }
  } else if (mime === 'image/webp' && tag(data, 0, 4) === 'RIFF' && tag(data, 8, 4) === 'WEBP') {
    const kind = tag(data, 12, 4)
    if (kind === 'VP8X' && !(data[20] & 2)) {
      w = 1 + (view.getUint32(24, true) & 0xffffff)
      h = 1 + (view.getUint32(27, true) & 0xffffff)
    } else if (kind === 'VP8L') {
      w = 1 + (view.getUint16(21, true) & 0x3fff)
      h = 1 + ((view.getUint32(21, true) >> 14) & 0x3fff)
    } else if (kind === 'VP8 ') {
      w = view.getUint16(26, true) & 0x3fff
      h = view.getUint16(28, true) & 0x3fff
    }
  }
  if (!w || !h || w > 8192 || h > 8192 || w * h > 16 * MB)
    throw new Error('Use a supported still image up to 8192 px per edge and 16 megapixels')
  return { w, h, pixels: w * h }
}

export function blankStats(): Stats {
  return { triangles: 0, draws: 0, pixels: 0, vertices: 0, lights: 0, clips: 0 }
}
export function budget(stats: Stats) {
  for (const key of ['draws', 'lights', 'triangles', 'vertices', 'pixels'] as const) {
    if (stats[key] > limit[key])
      throw new Error('Scene exceeds the browser budget for ' + key + ' (' + limit[key] + ')')
  }
}
type Primitive = { indices?: number; attributes: { POSITION: number }; mode?: number; targets?: unknown[] }
export type Gltf = {
  asset: { version: string }
  buffers?: { byteLength: number }[]
  bufferViews?: { buffer: number; byteOffset?: number; byteLength: number }[]
  accessors?: { count: number; min?: number[]; max?: number[]; normalized?: boolean }[]
  images?: { mimeType: string; bufferView: number }[]
  nodes?: {
    mesh?: number
    matrix?: number[]
    scale?: number[]
    rotation?: number[]
    translation?: number[]
    skin?: number
    children?: number[]
    extensions?: {
      KHR_lights_punctual?: unknown
      EXT_mesh_gpu_instancing?: { attributes: Record<string, number> }
    }
  }[]
  meshes?: { primitives: Primitive[] }[]
  scenes?: { nodes?: number[] }[]
  scene?: number
  animations?: unknown[]
  textures?: unknown[]
  materials?: { pbrMetallicRoughness?: { baseColorFactor?: number[] }; doubleSided?: boolean }[]
}

// Reject non-embedded content and over-budget geometry before building the viewer.
export function inspectGLB(data: Uint8Array) {
  if (data.byteLength > limit.glb || data.byteLength < 20)
    throw new Error(
      'Expected a GLB up to ' + limit.glb / MB + ' MiB. Split large models into independent layers.'
    )
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength)
  const u32 = (i: number) => view.getUint32(i, true)
  if (u32(0) !== 0x46546c67 || u32(4) !== 2 || u32(8) !== data.length || u32(16) !== 0x4e4f534a)
    throw new Error('Expected a glTF 2.0 binary file')
  const end = 20 + count(u32(12), data.length - 20)
  if (end % 4) throw new Error('Unaligned GLB header')
  const json: Gltf = JSON.parse(decoder.decode(data.subarray(20, end)), (key, value) => {
    if (key === 'uri')
      throw new Error('Embed buffers and images inside the GLB. External links and data URIs are disabled.')
    if (
      [
        'KHR_draco_mesh_compression',
        'EXT_meshopt_compression',
        'KHR_meshopt_compression',
        'KHR_texture_basisu',
      ].includes(key)
    )
      throw new Error('Export uncompressed geometry with embedded PNG, JPEG or WebP images')
    if (key === '__proto__' || key === 'prototype' || key === 'constructor')
      throw new Error('Unsupported metadata key')
    return value
  })
  if (json.asset?.version !== '2.0') throw new Error('Use glTF 2.0')
  if (end !== data.length && (u32(end + 4) !== 0x004e4942 || end + 8 + u32(end) !== data.length))
    throw new Error('Expected exactly one binary chunk')
  const binary = data.subarray(end + 8)
  if ((json.buffers?.length ?? 0) > 1 || (json.buffers?.[0]?.byteLength ?? 0) > binary.length)
    throw new Error('Invalid buffer length')
  const stats = blankStats()
  for (const image of json.images ?? []) {
    const b = json.bufferViews?.[image.bufferView]
    if (!b || b.buffer !== 0) throw new Error('Image must use the embedded buffer')
    const start = count(b.byteOffset ?? 0, binary.length)
    stats.pixels += imageSize(
      binary.subarray(start, start + count(b.byteLength, binary.length - start)),
      image.mimeType
    ).pixels
    budget(stats)
  }
  let total = 0
  for (const accessor of json.accessors ?? []) total += count(accessor.count, 12000000)
  if (total > 32000000) throw new Error('Too many accessor elements')
  const size = (i: number) => count(json.accessors?.[i]?.count, 12000000)
  const nodes = json.nodes ?? []
  if (nodes.length > 10000 || (json.animations?.length ?? 0) > 256)
    throw new Error('Too many nodes or animation clips')
  const visited = new Set<number>()
  const visit = (index: number, depth: number) => {
    const node = nodes[index]
    if (!node || depth > 128 || visited.has(index)) throw new Error('Invalid scene hierarchy')
    visited.add(index)
    if (node.extensions?.KHR_lights_punctual) stats.lights++
    const attr = node.extensions?.EXT_mesh_gpu_instancing?.attributes
    const instances = attr ? size(Object.values(attr)[0]) : 1
    if (node.mesh !== undefined) {
      const mesh = json.meshes?.[node.mesh]
      if (!mesh) throw new Error('Missing mesh')
      for (const p of mesh.primitives) {
        const n = size(p.attributes.POSITION)
        const indices = p.indices === undefined ? n : size(p.indices)
        const mode = p.mode ?? 4
        const triangles =
          mode === 4 ? Math.floor(indices / 3) : mode === 5 || mode === 6 ? Math.max(0, indices - 2) : 0
        stats.triangles += instances * triangles
        stats.vertices += n * instances
        stats.draws++
        budget(stats)
      }
    }
    for (const child of node.children ?? []) visit(child, depth + 1)
  }
  for (const root of json.scenes?.[json.scene ?? 0]?.nodes ?? []) visit(root, 0)
  stats.clips = json.animations?.length ?? 0
  budget(stats)
  if (!stats.draws && !stats.lights) throw new Error('Include geometry or a light in the default scene')
  return { json, stats, binary }
}
