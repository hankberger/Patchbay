// Tiny synthetic buffers created only in memory or in a disposable test directory.
import { crc32, deflateSync } from 'node:zlib'
import { AnimationClip, Mesh, MeshStandardMaterial, PlaneGeometry, VectorKeyframeTrack } from 'three'
import { encodeGLB } from '../scripts/author.ts'

export function png(width = 2, height = 1) {
  const chunk = (kind: string, payload: Buffer) => {
    const buf = Buffer.alloc(payload.length + 12)
    buf.writeUInt32BE(payload.length)
    buf.write(kind, 4)
    payload.copy(buf, 8)
    buf.writeUInt32BE(crc32(buf.subarray(4, -4)), buf.length - 4)
    return buf
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width)
  header.writeUInt32BE(height, 4)
  header.set([8, 2], 8)
  const row = Buffer.alloc(3 * width + 1, 188)
  row[0] = 0
  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(Buffer.concat(Array(height).fill(row)))),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

export function repack(obj: unknown, data: Uint8Array) {
  const text = Buffer.from(JSON.stringify(obj))
  const n = Math.ceil(text.length / 4) * 4,
    m = Math.ceil(data.length / 4) * 4
  const out = Buffer.alloc(28 + n + m)
  out.write('glTF')
  out.writeUInt32LE(2, 4)
  out.writeUInt32LE(out.length, 8)
  out.writeUInt32LE(n, 12)
  out.write('JSON', 16)
  out.fill(32, 20, 20 + n)
  text.copy(out, 20)
  out.writeUInt32LE(m, 20 + n)
  out.writeUInt32LE(0x004e4942, 24 + n)
  out.set(data, 28 + n)
  return out
}
export async function trianglePair(texture = false, animate = false) {
  const mesh = new Mesh(new PlaneGeometry(), new MeshStandardMaterial())
  mesh.name = 'test'
  const clips = animate
    ? [
        new AnimationClip('test', 1, [
          new VectorKeyframeTrack('test.position', [0, 1], [0, 0, 0, 0, 0.1, 0]),
        ]),
      ]
    : []
  const bytes = await encodeGLB(mesh, clips)
  if (!texture) return bytes
  const len = bytes.readUInt32LE(12)
  const obj = JSON.parse(bytes.subarray(20, 20 + len).toString())
  const image = png(),
    binary = bytes.subarray(28 + len)
  obj.images = [{ bufferView: obj.bufferViews.length, mimeType: 'image/png' }]
  obj.bufferViews.push({ buffer: 0, byteOffset: binary.length, byteLength: image.length })
  obj.textures = [{ source: 0 }]
  obj.materials[0].pbrMetallicRoughness.baseColorTexture = { index: 0 }
  obj.buffers[0].byteLength = binary.length + image.length
  return repack(obj, Buffer.concat([binary, image]))
}
export const triangleUSD = Buffer.from(
  [
    '#usda 1.0',
    '(',
    '    metersPerUnit = 1',
    '    upAxis = "Y"',
    ')',
    '',
    'def Mesh "Test"',
    '{',
    '    int[] faceVertexCounts = [3]',
    '    int[] faceVertexIndices = [0, 1, 2]',
    '    point3f[] points = [(0,0,0),(1,0,0),(0,1,0)]',
    '}',
  ].join('\n') + '\n'
)
export const json = (data: unknown) => Buffer.from(JSON.stringify(data))
