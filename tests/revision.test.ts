import { test } from 'node:test'
import type { TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'
import { compare, review } from '../scripts/revision.ts'
import { json, trianglePair, triangleUSD } from './fixtures.ts'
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
