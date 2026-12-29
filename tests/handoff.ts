import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { cpSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { triangleUSD } from './fixtures.ts'
import { scratch } from './temp.ts'

const tmp = scratch(resolve('tmp'))
const cwd = tmp.path
const env = {
  ...process.env,
  GIT_ALLOW_PROTOCOL: '',
  GIT_TERMINAL_PROMPT: '0',
  GH_TOKEN: '',
  GITHUB_TOKEN: '',
}
const run = (cmd: string, ...args: string[]) =>
  execFileSync(cmd, args, { cwd, env, encoding: 'utf8', stdio: 'pipe' }).trim()
const git = (...args: string[]) =>
  run(
    'git',
    '-c',
    'user.name=Test',
    '-c',
    'user.email=test@example.invalid',
    '-c',
    'commit.gpgsign=false',
    ...args
  )
const agent = (...args: string[]) => run(process.execPath, resolve('scripts/contribute.ts'), ...args)
try {
  cpSync('src', join(cwd, 'src'), { recursive: true })
  mkdirSync(join(cwd, 'docs'))
  cpSync('docs/notices.md', join(cwd, 'docs/notices.md'))
  mkdirSync(join(cwd, 'world'))
  writeFileSync(join(cwd, 'world/.gitkeep'), '')
  git('init', '-q', '-b', 'main')
  git('add', '.')
  git('commit', '-qm', 'Base')
  git('remote', 'add', 'origin', 'https://github.com/example-contributor/fork.git')
  git('remote', 'add', 'upstream', 'https://github.com/example-community/world.git')
  git('update-ref', 'refs/remotes/upstream/main', git('rev-parse', 'HEAD'))
  git('switch', '-qc', 'proposal')
  writeFileSync(join(cwd, 'world/proposal.usda'), triangleUSD)
  git('add', 'world')
  git('commit', '-qm', 'Proposed contribution')
  const result = agent('prepare')
  const id = /Preview ID ([a-f0-9]{24})/.exec(result)?.[1]
  assert.ok(id, result)
  const dir = join(cwd, 'dist/contribution')
  for (const file of ['before.png', 'after.png', 'index.html', 'web/index.html', 'submission.json'])
    assert.ok(statSync(join(dir, file)).size > 0)
  const report = JSON.parse(readFileSync(join(dir, 'report.json'), 'utf8'))
  assert.equal(report.head, git('rev-parse', 'HEAD'))
  assert.equal(report.before.layers, 0)
  assert.equal(report.after.layers, 1)
  assert.throws(() => agent('submit', '--dry-run'), /approval/)
  assert.match(agent('submit', '--dry-run', '--approved', id), /Dry run/)
  writeFileSync(join(cwd, 'world/proposal.json'), '{}')
  assert.throws(() => agent('submit', '--dry-run', '--approved', id), /clean checkout/)
  console.log(
    'Agent handoff passed. Local before and after, verified web build, approval, dry run and blocked edits. No push or PR.'
  )
} finally {
  tmp.cleanup()
}
