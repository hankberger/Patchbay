import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { workspace } from './temp.ts'
import { trianglePair, triangleUSD, json, repack, png } from './fixtures.ts'
import { compile, checkFile, readWorld } from '../scripts/assets.ts'
import { exportUsd } from '../scripts/usd.ts'
import { inspectGLB } from '../src/glb.ts'
import { brief, validPose } from '../src/world.ts'

test('no content required, no default world assets or camera in export', async (t) => {
  const dir = workspace(t)
  const blank = await readWorld(dir)
  assert.deepEqual(blank.scene.layers, [])
  assert.deepEqual(blank.scene.view, {})
  assert.equal(blank.files.size, 0)
  assert.equal(blank.stats.triangles, 0)
  await exportUsd(blank, dir)
  assert.doesNotMatch(readFileSync(join(dir, 'Patchbay.usda'), 'utf8'), /references|Mesh|Light|Camera/)
})
test('multiple layers can share a point or model, including high, underground and fractional positions', async () => {
  const b = await trianglePair()
  const files = new Map([
    ['one.glb', b],
    ['one.json', json({ credits: ['A', 'B'], title: 'one', position: [713.02, -24, 1024] })],
    ['two.glb', b],
    ['two.json', json({ position: [713.02, -24, 1024], scale: 28, rotation: [45, 90, 270] })],
  ])
  const a = await compile(files)
  assert.equal(a.files.size, 1)
  assert.equal(a.scene.layers.length, 2)
  assert.deepEqual(a.scene.layers[0].position, [713.02, -24, 1024])
  assert.equal(a.stats.triangles, 4)
  assert.equal(a.scene.version, (await compile(new Map([...files].reverse()))).scene.version)
  files.delete('two.json')
  assert.notEqual(a.scene.version, (await compile(files)).scene.version)
})
test('GLB with embedded texture and animation plus standalone text USD both produce static USD layers', async (t) => {
  const dir = workspace(t)
  const built = await compile(
    new Map([
      ['m-1.glb', await trianglePair(true, true)],
      ['m_1.usda', triangleUSD],
      ['m-1.json', json({ position: [70, -3, 8], credits: ['a', 'b'], license: 'per contributor' })],
    ])
  )
  assert.equal(built.stats.triangles, 3)
  assert.equal(built.stats.pixels, 2)
  assert.equal(built.stats.clips, 1)
  assert.equal(built.scene.layers[1].source, 'usda')
  await exportUsd(built, dir)
  const root = readFileSync(join(dir, 'Patchbay.usda'), 'utf8')
  assert.match(root, /layers\/m-1.usda/)
  assert.match(root, /L_m_1_/)
  assert.match(readFileSync(join(dir, 'layers/m-1.usda'), 'utf8'), /\(69.5, -2.5, 8\)/)
})
test('a panorama, camera and lighting can precede all geometry', async () => {
  const view = {
    camera: { eye: [60, 1, 5], target: [40, -23, 0] },
    ambient: 0,
    key: 0,
    skyIntensity: 0.5,
    credits: ['author'],
  }
  const result = await compile(
    new Map([
      ['view.json', json(view)],
      ['sky.png', png()],
    ])
  )
  assert.deepEqual(result.scene.view, view)
  assert.equal(result.files.size, 1)
  assert.equal(result.scene.layers.length, 0)
  await assert.rejects(compile(new Map([['sky.png', png(2, 2)]])), /panorama/)
  await assert.rejects(
    compile(new Map([['view.json', json({ camera: { eye: [0, 0, 0], target: [0, 0, 0] } })]])),
    /differ/
  )
})
test('disallow remote resources, malformed binaries, unsupported compression and oversized textures', async () => {
  const b = await trianglePair(true)
  const { json: j, binary } = inspectGLB(b)
  assert.throws(() => inspectGLB(b.subarray(0, 20)))
  assert.throws(
    () => inspectGLB(repack({ ...j, images: [{ uri: 'https://example.invalid/p.png' }] }, binary)),
    /Embed/
  )
  assert.throws(
    () => inspectGLB(repack({ ...j, extensions: { KHR_draco_mesh_compression: {} } }, binary)),
    /uncompressed/
  )
  const bytes = Buffer.from(binary)
  bytes.writeUInt32BE(20000, bytes.indexOf('IHDR') + 4)
  assert.throws(() => inspectGLB(repack(j, bytes)), /megapixels/)
  await assert.rejects(
    compile(new Map([['bad.usda', Buffer.from('#usda 1.0\n@outside.usda@')]])),
    /self-contained/
  )
  await assert.rejects(compile(new Map([['bad.glb', repack({ ...j, scene: 20 }, binary)]])), /geometry/)
})
test('content boundary applies to regular filenames and whole scene cost', async (t) => {
  const dir = workspace(t)
  for (const path of [
    'extra.js',
    '../thing.glb',
    'demo.gltf',
    'folder/a.glb',
    'view.glb',
    'aux.usda',
    'a.glb\n',
  ])
    assert.throws(() => checkFile(path, 50))
  assert.throws(() => checkFile('huge.glb', 33 * 1024 * 1024), /exceeds/)
  assert.throws(() => checkFile('tiny.json', 16385), /exceeds/)
  const bytes = await trianglePair()
  const { json: j, binary } = inspectGLB(bytes)
  const nodes = Array.from({ length: 2501 }, () => ({ mesh: 0 }))
  assert.throws(
    () => inspectGLB(repack({ ...j, nodes, scenes: [{ nodes: nodes.map((_, i) => i) }] }, binary)),
    /budget/
  )
  mkdirSync(join(dir, 'bad.glb'))
  await assert.rejects(async () => readWorld(dir), /regular/)
})
test('reject detached metadata, ambiguous IDs, unsupported settings and invalid transforms', async () => {
  const m = new Map([['id.json', json({ title: 'Shared' })]])
  await assert.rejects(compile(m), /no matching model/)
  m.set('id.glb', await trianglePair())
  m.set('id.usda', triangleUSD)
  await assert.rejects(compile(m), /unique ID/)
  m.delete('id.usda')
  for (const invalid of [
    { title: '<script>' },
    { position: [0, 0] },
    { script: 'hi' },
    { scale: 0 },
    { rotation: [0, 0, null] },
  ]) {
    m.set('id.json', json(invalid))
    await assert.rejects(compile(m))
  }
  await assert.rejects(compile(new Map([['view.json', json({ skyTexture: 'http://example.invalid' })]])))
})
test('brief uses the selected point and ID without including untrusted contributor prose', () => {
  const a = brief('https://github.com/owner/repo', [1.12345, -2, 4], 'entry')
  assert.match(a, /owner\/repo/)
  assert.match(a, /entry/)
  assert.match(a, /-2, 4/)
  assert.match(a, /USDA/)
  assert.match(a, /scripts\/author\.ts/)
  assert.match(a, /Only publish with my approval/)
  assert.doesNotMatch(a, /plot|starter|island|upload|\.zip/i)
  assert.ok(validPose({ eye: [1, 0, 0], target: [0, 0, 0] }))
  assert.ok(!validPose({ eye: [0, 0, 0], target: [0, 0, 0] }))
  assert.ok(!validPose({ eye: [1, '2', 3], target: [0, 0, 0] }))
})
