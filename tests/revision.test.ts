import { test } from 'node:test'
import type { TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'
import { compare, review } from '../scripts/revision.ts'
import { json, trianglePair, triangleUSD, repack } from './fixtures.ts'
import { inspectGLB } from '../src/glb.ts'
import { approved, contribution, previewId } from '../scripts/contribute.ts'
import { workspace } from './temp.ts'

function fixture(t: TestContext) {
  const path = workspace(t)
  function git(...args: string[]) {
    return execFileSync(
      'git',
      [
        '-c',
        'user.name=Patchbay Test',
        '-c',
        'user.email=test@example.invalid',
        '-c',
        'commit.gpgsign=false',
        '-c',
        'core.autocrlf=false',
        '-c',
        'core.fileMode=false',
        ...args,
      ],
      { cwd: path, encoding: 'utf8', stdio: 'pipe' }
    ).trim()
  }
  const write = (file: string, data: Buffer) => writeFileSync(join(path, file), data)
  const add = () => {
    git('add', '.')
    git('commit', '-qm', 'Test revision')
    return git('rev-parse', 'HEAD')
  }
  git('init', '-q', '-b', 'main')
  mkdirSync(join(path, 'world'))
  write('world/.gitkeep', Buffer.alloc(0))
  const base = add()
  return { path, git, write, add, base }
}

test('an empty base accepts a first multi-file PR with model, placement and environment', async (t) => {
  const { path, write, base, add } = fixture(t)
  write('world/start.glb', await trianglePair())
  write('world/start.json', json({ credits: ['person'], position: [100, 10, 50] }))
  write('world/view.json', json({ background: '#ddecdd' }))
  const head = add()
  write('world/start.glb', Buffer.from('an uncommitted change'))
  const r = await review(path, base, head, join(path, 'review'))
  assert.equal(r.changes.length, 3)
  assert.equal(r.before.layers, 0)
  assert.equal(r.after.layers, 1)
  const html = readFileSync(join(path, 'review/index.html'), 'utf8')
  assert.match(html, /"host":"review"/)
  assert.match(html, /"position":\[100,10,50\]/)
  assert.doesNotMatch(html, /an uncommitted change|<script[^>]+\bsrc=/i)
})
test('a simulated PR merge preserves other changes already on main', async (t) => {
  const { path, write, add, git } = fixture(t)
  git('switch', '-qc', 'contributor')
  write('world/test.usda', triangleUSD)
  add()
  git('switch', '-q', 'main')
  write('world/other.glb', await trianglePair())
  const base = add()
  git('merge', '--no-ff', '-qm', 'merge', 'contributor')
  const r = await review(path, base, 'HEAD', join(path, 'review'))
  assert.deepEqual(r.changes, [{ path: 'world/test.usda', kind: 'added' }])
  assert.equal(r.before.layers, 1)
  assert.equal(r.after.layers, 2)
  assert.equal(r.after.triangles, 3)
})
test('shared revisions, changed attribution and removals are reported for human review', async (t) => {
  const { path, write, add } = fixture(t)
  write('world/a.glb', await trianglePair())
  write('world/a.json', json({ credits: ['one'] }))
  const first = add()
  write('world/a.json', json({ credits: ['one', 'two'] }))
  write('world/b.usda', triangleUSD)
  const second = add()
  assert.deepEqual(
    compare(path, first, second).changes.map((x) => x.kind),
    ['changed', 'added']
  )
  unlinkSync(join(path, 'world/a.json'))
  unlinkSync(join(path, 'world/a.glb'))
  const result = await review(path, second, add(), join(path, 'out'))
  assert.equal(result.after.layers, 1)
  assert.ok(result.changes.every((c) => c.kind === 'removed'))
})
test('candidate content cannot mix changes to the engine, files outside world, scripts or executable modes', async (t) => {
  const { path, write, base, add, git } = fixture(t)
  write('world/a.glb', await trianglePair())
  git('add', 'world/a.glb')
  git('update-index', '--chmod=+x', 'world/a.glb')
  git('commit', '-qm', 'bad mode')
  assert.throws(() => compare(path, base, 'HEAD'), /regular non-executable/)
  git('update-index', '--chmod=-x', 'world/a.glb')
  write('world/script.js', Buffer.from('not executed'))
  assert.throws(() => compare(path, base, add()), /Unexpected path/)
  write('package.json', json({ scripts: {} }))
  assert.throws(() => compare(path, base, add()), /inside world/)
  assert.throws(() => compare(path, 'HEAD', base), /ancestor/)
  assert.throws(() => compare(path, base, base), /No world changes/)
  assert.throws(() => compare(path, '--help', 'HEAD'), /resolve Git revision/)
})

test('the combined queue candidate fails when two individually valid changes exhaust one view', async (t) => {
  const { path, git, write, base, add } = fixture(t)
  const output = workspace(t)
  const model = inspectGLB(await trianglePair())
  const nodes = Array.from({ length: 301 }, () => ({ mesh: 0 }))
  const layer = repack({ ...model.json, nodes, scenes: [{ nodes: nodes.map((_, i) => i) }] }, model.binary)
  git('switch', '-qc', 'first')
  write('world/first.glb', layer)
  assert.equal((await review(path, base, add(), output)).after.opening.draws, 301)
  git('switch', '-qc', 'second', 'main')
  write('world/second.glb', layer)
  assert.equal((await review(path, base, add(), output)).after.opening.draws, 301)
  git('merge', '--no-ff', '-qm', 'queued together', 'first')
  await assert.rejects(review(path, base, 'HEAD', output), /Opening view exceeds draws \(602 > 600\)/)
})

test('different files with a competing layer ID fail even when Git can merge them', async (t) => {
  const { path, write, add, base } = fixture(t)
  write('world/both.glb', await trianglePair())
  write('world/both.usda', triangleUSD)
  await assert.rejects(review(path, base, add(), join(path, 'preview')), /unique ID/)
})

test('approval fingerprint binds the public commit, fork, upstream, text and rendered files', async (t) => {
  const { path, write, git, add, base } = fixture(t)
  git('switch', '-qc', 'my-change')
  git('remote', 'add', 'origin', 'git@github.com:maker/fork.git')
  git('remote', 'add', 'upstream', 'https://github.com/community/world.git')
  git('update-ref', 'refs/remotes/upstream/main', base)
  write('world/new.glb', await trianglePair())
  const head = add()
  const draft = { ...contribution(path), title: 'My title', body: 'My credits' }
  const folder = join(path, 'preview')
  mkdirSync(folder)
  const save = (body: string) => write('preview/submission.json', json({ ...draft, body }))
  save(draft.body)
  for (const f of ['before.png', 'after.png', 'report.json', 'index.html'])
    write('preview/' + f, Buffer.from(f))
  const id = previewId(folder, draft)
  assert.throws(() => approved(path, folder), /explicit user approval/)
  assert.equal(approved(path, folder, id).head, head)
  assert.equal(approved(path, folder, id).destination.fork, 'maker/fork')
  save('Changed after preview')
  assert.throws(() => approved(path, folder, id), /changed/)
  save(draft.body)
  git('remote', 'set-url', 'origin', 'https://github.com/other/world.git')
  assert.throws(() => approved(path, folder, id), /changed/)
  git('remote', 'set-url', 'origin', 'git@github.com:maker/fork.git')
  write('preview/after.png', Buffer.from('another preview'))
  assert.throws(() => approved(path, folder, id), /changed/)
  write('preview/after.png', Buffer.from('after.png'))
  write('world/new.json', json({ credits: ['new'] }))
  assert.throws(() => approved(path, folder, id), /clean checkout/)
  git('add', 'world/new.json')
  git('commit', '--amend', '-qm', 'Different revision')
  assert.throws(() => approved(path, folder, id), /changed/)
})
