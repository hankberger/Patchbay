import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Color, Group, InstancedMesh, Matrix4, Mesh, MeshStandardMaterial, Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { inspectGLB } from '../src/glb.ts'
import { applyPlacement } from '../src/placement.ts'
import type { Compiled } from './assets.ts'

function header(root: string) {
  return [
    '#usda 1.0',
    '(',
    '    defaultPrim = "' + root + '"',
    '    metersPerUnit = 1',
    '    upAxis = "Y"',
    ')',
    '',
  ].join('\n')
}
function tuple(values: number[]) {
  return (
    '(' +
    values
      .map((n) => {
        if (!Number.isFinite(n)) throw new Error('Non-finite mesh coordinate')
        return +n.toPrecision(8)
      })
      .join(', ') +
    ')'
  )
}

// Repack without texture slots so the offline Node geometry exporter needs no GPU or image decoder.
function staticBinary(bytes: Buffer) {
  const { json, binary } = inspectGLB(bytes)
  delete json.textures
  delete json.images
  delete json.animations
  if (json.materials)
    json.materials = json.materials.map((m) => ({
      doubleSided: m.doubleSided,
      pbrMetallicRoughness: { baseColorFactor: m.pbrMetallicRoughness?.baseColorFactor },
    }))
  const text = Buffer.from(JSON.stringify(json))
  const n = Math.ceil(text.length / 4) * 4
  const out = Buffer.alloc(20 + n + (binary.length ? 8 + binary.length : 0), 32)
  bytes.copy(out, 0, 0, 20)
  out.writeUInt32LE(out.length, 8)
  out.writeUInt32LE(n, 12)
  text.copy(out, 20)
  if (binary.length) {
    out.writeUInt32LE(binary.length, 20 + n)
    out.writeUInt32LE(0x004e4942, 24 + n)
    out.set(binary, 28 + n)
  }
  return out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength) as ArrayBuffer
}
function meshLines(mesh: Mesh, transform: Matrix4, index: number, tint: Color) {
  const geo = mesh.geometry
  const positions = geo.getAttribute('position'),
    colors = geo.getAttribute('color')
  const material = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as MeshStandardMaterial
  const base = (material.color?.clone() ?? new Color(0xffffff)).multiply(tint)
  const points: string[] = [],
    rgb: string[] = []
  const p = new Vector3(),
    c = new Color()
  for (let i = 0; i < positions.count; i++) {
    mesh.getVertexPosition(i, p).applyMatrix4(transform)
    points.push(tuple(p.toArray()))
    if (colors) rgb.push(tuple(c.fromBufferAttribute(colors, i).multiply(base).toArray()))
  }
  const faces = geo.index
    ? Array.from(geo.index.array)
    : Array.from({ length: positions.count }, (_, k) => k)
  const count = faces.length / 3
  return [
    '    def Mesh "Mesh_' + index + '"',
    '    {',
    '        uniform token subdivisionScheme = "none"',
    '        uniform token orientation = "' +
      (transform.determinant() < 0 ? 'leftHanded' : 'rightHanded') +
      '"',
    '        point3f[] points = [' + points.join(', ') + ']',
    '        int[] faceVertexCounts = [' + Array(count).fill(3).join(', ') + ']',
    '        int[] faceVertexIndices = [' + faces.join(', ') + ']',
    '        color3f[] primvars:displayColor = [' +
      (colors ? rgb.join(', ') : tuple(base.toArray())) +
      '] (',
    '            interpolation = "' + (colors ? 'vertex' : 'constant') + '"',
    '        )',
    '    }',
  ]
}

export async function exportUsd(compiled: Compiled, dir: string) {
  mkdirSync(join(dir, 'layers'), { recursive: true })
  const root = [header('Patchbay'), 'def Xform "Patchbay"', '{']
  const names = new Set<string>()
  for (const layer of compiled.scene.layers) {
    const object = await new GLTFLoader().parseAsync(staticBinary(compiled.files.get(layer.file)!), '')
    const group = new Group()
    group.add(object.scene)
    applyPlacement(group, layer)
    const lines = [
      header('Layer'),
      'def Xform "Layer" (',
      '    displayName = ' + JSON.stringify(layer.title ?? layer.id),
      ')',
      '{',
      '    custom string patchbay:id = ' + JSON.stringify(layer.id),
      '    custom string[] patchbay:credits = ' + JSON.stringify(layer.credits ?? []),
    ]
    if (layer.license) lines.push('    custom string patchbay:license = ' + JSON.stringify(layer.license))
    let n = 0
    object.scene.traverse((obj) => {
      if (!(obj instanceof Mesh)) return
      if (obj instanceof InstancedMesh) {
        const mat = new Matrix4(),
          tint = new Color()
        for (let k = 0; k < obj.count; k++) {
          obj.getMatrixAt(k, mat)
          if (obj.instanceColor) obj.getColorAt(k, tint)
          lines.push(...meshLines(obj, mat.premultiply(obj.matrixWorld), n++, tint))
        }
      } else lines.push(...meshLines(obj, obj.matrixWorld, n++, new Color()))
    })
    lines.push('}', '')
    const file = layer.id + '.usda'
    writeFileSync(join(dir, 'layers', file), lines.join('\n'))
    let name = 'L_' + layer.id.replaceAll('-', '_')
    while (names.has(name)) name += '_'
    names.add(name)
    root.push(
      '    def "' + name + '" (',
      '        prepend references = @./layers/' + file + '@',
      '    )',
      '    {',
      '    }'
    )
  }
  root.push('}', '')
  writeFileSync(join(dir, 'Patchbay.usda'), root.join('\n'))
  console.log(
    'Exported ' + compiled.scene.layers.length + ' static layer(s) to ' + join(dir, 'Patchbay.usda')
  )
}
