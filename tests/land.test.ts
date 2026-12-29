import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { contentOnly, land, mergePolicy } from '../scripts/land.ts'

const rulesFor = (name: 'main' | 'queue') =>
  JSON.parse(readFileSync('.github/' + name + '.ruleset.json', 'utf8')).rules
const repo = 'community/patchbay'
const run = {
  path: '.github/workflows/world.yml',
  event: 'pull_request',
  conclusion: 'success',
  head_branch: 'change',
  head_sha: 'a'.repeat(40),
  head_repository: { id: 2, full_name: 'artist/patchbay' },
}
function simulation(template: 'main' | 'queue' = 'main') {
  const files = [
    { filename: 'world/a.glb', status: 'removed' },
    { filename: 'world/b.usda', status: 'added' },
    { filename: 'world/view.json', status: 'modified' },
    { filename: 'world/sky.png', status: 'modified' },
  ]
  const rules = rulesFor(template)
  const pr = {
    number: 9,
    state: 'open',
    draft: false,
    changed_files: files.length,
    base: { ref: 'main', repo: { id: 1, full_name: repo }, sha: 'b'.repeat(40) },
    head: { ref: run.head_branch, sha: run.head_sha, repo: run.head_repository },
  }
  const writes: { path: string; body: object | undefined }[] = []
  async function api(path: string, method = 'GET', body?: object) {
    if (method !== 'GET') {
      writes.push({ path, body })
      if (path.endsWith('merge-async')) return { status: 'enqueued' }
      if (path.endsWith('merge')) return { merged: true }
      return {}
    }
    if (path.startsWith('/pulls?')) return [pr]
    if (path === '/pulls/9') return pr
    if (path.startsWith('/pulls/9/files?')) return files
    if (path.startsWith('/rules/branches/main')) return rules
    throw new Error('Unexpected path ' + path)
  }
  return { api, writes, pr, files, rules }
}

test('all content including edits, shared settings and removals is eligible, bound to the tested SHA', async () => {
  const { api, writes } = simulation('queue')
  assert.equal(await land(repo, run, api, 'app'), 'Protected PR enqueued')
  assert.deepEqual(writes[0], {
    path: '/pulls/9/merge-async',
    body: { sha: run.head_sha, merge_action: 'merge_queue' },
  })
  assert.equal(writes.length, 1)
})
test('built-in token requests only a pinned merge and a main build, never a review', async () => {
  const { api, writes } = simulation()
  assert.match(await land(repo, run, api, 'actions'), /fresh main build/)
  assert.deepEqual(writes, [
    { path: '/pulls/9/merge', body: { sha: run.head_sha, merge_method: 'squash' } },
    { path: '/dispatches', body: { event_type: 'patchbay-world-merged' } },
  ])
})
test('no dispatch on a refused merge and no Actions writes for a queue', async () => {
  const { api, writes } = simulation()
  await assert.rejects(
    land(
      repo,
      run,
      async (path, method, body) =>
        path === '/pulls/9/merge' ? { merged: false } : api(path, method, body),
      'actions'
    ),
    /did not complete/
  )
  assert.deepEqual(writes, [])
  const queue = simulation('queue')
  await assert.rejects(land(repo, run, queue.api, 'actions'), /dedicated GitHub App/)
  assert.deepEqual(queue.writes, [])
})
test('missing controls block writes and a strict up-to-date rule works without queue support', async () => {
  const { api, writes, rules } = simulation()
  rules.at(-1).parameters.strict_required_status_checks_policy = false
  assert.throws(() => mergePolicy(rules), /protection/)
  await assert.rejects(land(repo, run, api, 'actions'), /protection/)
  assert.deepEqual(writes, [])
  rules.at(-1).parameters.strict_required_status_checks_policy = true
  assert.equal(await land(repo, run, api, 'app'), 'Merged through strict checks')
  assert.equal(writes.length, 1)
  assert.deepEqual(writes[0], {
    path: '/pulls/9/merge',
    body: { sha: run.head_sha, merge_method: 'squash' },
  })
  rules.at(-1).parameters.required_status_checks[0].integration_id = 1
  assert.throws(() => mergePolicy(rules), /protection/)
})
test('fail closed without mandatory code-owner review, dismissed stale approvals or resolved threads', async () => {
  for (const key of [
    'require_code_owner_review',
    'dismiss_stale_reviews_on_push',
    'required_review_thread_resolution',
  ]) {
    const { api, writes, rules } = simulation()
    rules.find((r: { type: string }) => r.type === 'pull_request').parameters[key] = false
    await assert.rejects(land(repo, run, api, 'actions'), /protection/)
    assert.deepEqual(writes, [])
  }
})
test('default ownership protects new files, tooling, workflows and the ownership file itself', () => {
  const [owner, ...exceptions] = readFileSync('.github/CODEOWNERS', 'utf8')
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter((s) => s && !s.startsWith('#'))
  assert.match(owner, /^\*\s+@[\w-]+(?:\/[\w-]+)?(?:\s+@[\w-]+(?:\/[\w-]+)?)*$/)
  assert.deepEqual(exceptions.sort(), [
    '/world/*.glb',
    '/world/*.json',
    '/world/*.usda',
    '/world/sky.jpg',
    '/world/sky.png',
  ])
  for (const template of ['main', 'queue'] as const) {
    const pr = rulesFor(template).find((r: { type: string }) => r.type === 'pull_request')
    assert.equal(pr.parameters.required_approving_review_count, 0)
    assert.equal(pr.parameters.require_code_owner_review, true)
    assert.equal(pr.parameters.require_last_push_approval, false)
  }
})
test('no merges for failed or unrelated runs, drafts, stale heads, missing files or mixed changes', async () => {
  for (const input of [
    { ...run, event: 'push' },
    { ...run, path: '.github/workflows/other.yml' },
    { ...run, conclusion: 'cancelled' },
    { ...run, conclusion: 'failure' },
    { ...run, head_sha: 'c'.repeat(40) },
    { ...run, head_repository: { id: 5, full_name: 'other/fork' } },
  ]) {
    const { api, writes } = simulation()
    await land(repo, input, api, 'actions')
    assert.deepEqual(writes, [])
  }
  const a = simulation()
  a.pr.draft = true
  await land(repo, run, a.api, 'actions')
  a.pr.draft = false
  a.files[0].filename = '.github/workflows/world.yml'
  await land(repo, run, a.api, 'actions')
  a.files.shift()
  await land(repo, run, a.api, 'actions')
  assert.deepEqual(a.writes, [])
  assert.equal(
    contentOnly([{ filename: 'world/a.json', previous_filename: 'src/main.ts', status: 'renamed' }], 1),
    false
  )
  assert.equal(
    contentOnly([{ filename: 'world/a.json', previous_filename: 'world/b.json', status: 'renamed' }], 1),
    true
  )
  for (const filename of [
    'world/.gitkeep',
    'world/../app.js',
    'world/a.js',
    'world/debug/file.glb',
    'src/world.ts',
    'README.md',
  ])
    assert.equal(contentOnly([{ filename, status: 'removed' }], 1), false)
})
test('deny a last-second swap after path classification', async () => {
  const { api, writes, pr } = simulation()
  let queries = 0
  await land(
    repo,
    run,
    async (path, method, body) => {
      if (path === '/pulls/9' && ++queries === 2)
        return { ...pr, head: { ...pr.head, sha: 'd'.repeat(40) } }
      return api(path, method, body)
    },
    'actions'
  )
  assert.deepEqual(writes, [])
})
