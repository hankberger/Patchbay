import assert from 'node:assert/strict'
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { compile } from '../scripts/assets.ts'
import { readWeb, writeWeb } from '../scripts/web.ts'
import { buildRevision, workerAssets } from '../scripts/worker-assets.ts'
import { json, png, trianglePair } from './fixtures.ts'
import { workspace } from './temp.ts'

test('hosted release metadata identifies the exact tested commit, even on a dashboard build', () => {
  const commit = 'a'.repeat(40)
  assert.equal(buildRevision({}), 'local')
  assert.equal(buildRevision({ GITHUB_SHA: commit }), commit)
  assert.equal(buildRevision({ WORKERS_CI_COMMIT_SHA: commit }), commit)
  assert.equal(
    buildRevision({ WORKERS_CI_COMMIT_SHA: 'main' }, () => commit),
    commit
  )
  assert.equal(
    buildRevision({ WORKERS_CI: '1' }, () => commit),
    commit
  )
  assert.throws(() => buildRevision({ WORKERS_CI_COMMIT_SHA: 'main' }, () => 'HEAD'), /full Git revision/)
  assert.throws(() => buildRevision({ GITHUB_SHA: 'main' }), /full Git revision/)
})

test('promotion preserves tested scene data and chunks, prunes removed content and rejects stray files', async (t) => {
  const root = workspace(t)
  const source = join(root, 'web')
  const output = join(root, 'worker')
  const glb = await trianglePair()
  const candidate = await compile(
    new Map([
      ['first.glb', glb],
      ['first.json', json({ title: 'A $& B', position: [1, 0, 0] })],
      ['second.glb', glb],
      ['sky.png', png()],
    ])
  )
  await writeWeb(candidate, source)
  const before = readWeb(source)
  const release = workerAssets(source, output)
  assert.equal(release.assets, 2)
  assert.equal(release.version, candidate.scene.version)
  assert.deepEqual(JSON.parse(readFileSync(join(output, 'revision.json'), 'utf8')), release)
  const page = readFileSync(join(output, 'index.html'), 'utf8')
  assert.equal(page, before.html.replace('"host":"static"', '"host":"live"'))
  assert.equal(readWeb(source).data.host, 'static')
  for (const [key, bytes] of candidate.files) {
    assert.deepEqual(readFileSync(join(output, 'content', key)), bytes)
  }
  const key = candidate.scene.layers[0].file
  writeFileSync(join(source, 'content', key), 'corrupted')
  assert.throws(() => workerAssets(source, output), /digest mismatch/)
  assert.equal(readFileSync(join(output, 'index.html'), 'utf8'), page)
  await writeWeb(await compile(new Map()), source)
  assert.equal(workerAssets(source, output).assets, 0)
  assert.deepEqual(readdirSync(join(output, 'content')), [])
  writeFileSync(join(output, 'review.html'), 'unpublished')
  assert.throws(() => workerAssets(source, output), /Unexpected path/)
})
