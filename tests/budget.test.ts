import assert from 'node:assert/strict'
import { test } from 'node:test'
import { checkFile, compile } from '../scripts/assets.ts'
import { inspectGLB } from '../src/glb.ts'
import { cameraAt, measureView, openingBudget, visibleLayers } from '../src/visibility.ts'
import { MB } from '../src/world.ts'
import type { CameraPose, Layer } from '../src/world.ts'
import { json, repack, trianglePair } from './fixtures.ts'

const camera: CameraPose = { eye: [0, 0, 10], target: [0, 0, 0] }

test('asset and opening limits are inclusive and repeated placements still consume draw and image budgets', async () => {
  for (const name of ['layer.glb', 'sky.jpg', 'sky.png']) {
    checkFile(name, 4 * MB)
    assert.throws(() => checkFile(name, 4 * MB + 1), /exceeds/)
  }
  const template = (await compile(new Map([['a.glb', await trianglePair(true)]]))).scene.layers[0]
  const layer = (file: string, bytes: number): Layer => ({ ...template, file, bytes })
  const a = layer('a', 4 * MB)
  const b = layer('b', 4 * MB)
  const world = { version: 'test', view: {}, layers: [a, b, a] }
  const cost = openingBudget(world, 4 * MB, 10)
  assert.equal(cost.bytes, 12 * MB)
  assert.equal(cost.requests, 3)
  assert.equal(cost.draws, 3)
  assert.equal(cost.pixels, 16)
  world.layers.push(layer('extra', 1))
  assert.throws(() => openingBudget(world, 4 * MB, 10), /exceeds bytes/)
  world.layers = Array.from({ length: 33 }, (_, i) => layer(String(i), 100))
  assert.throws(() => openingBudget(world, 0, 0), /exceeds requests/)
  assert.equal(measureView(world.layers, 0, 0).draws, 33)
})

test('nested model transforms and sidecars determine streaming bounds, moving layers remain resident', async () => {
  const { json: doc, binary } = inspectGLB(await trianglePair())
  doc.nodes!.push({ translation: [5, 0, 0], children: [0] })
  doc.scenes![0].nodes = [1]
  const source = new Map([
    ['placed.glb', repack(doc, binary)],
    ['placed.json', json({ position: [10, 0, 0], rotation: [0, 0, 90], scale: 2 })],
    ['moving.glb', await trianglePair(false, true)],
    ['moving.json', json({ position: [200, 0, 0] })],
    ['view.json', json({ camera })],
  ])
  const built = await compile(source)
  const bounds = built.scene.layers.find((l) => l.id === 'placed')!.bounds!
  assert.deepEqual(
    bounds.map((p) => p.map((n) => Math.round(n))),
    [
      [9, 9, 0],
      [11, 11, 0],
    ]
  )
  const visible = visibleLayers(built.scene.layers, cameraAt(camera, 16 / 9))
  assert.deepEqual(
    visible.map((l) => l.id),
    ['moving']
  )
  assert.equal(built.opening.requests, 1)
  assert.equal(built.files.size, 2)
})
