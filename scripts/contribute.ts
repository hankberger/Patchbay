import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync, unlinkSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { commit, review } from './revision.ts'
import { photograph } from './snapshot.ts'
import { checkWeb } from './check-web.ts'

const files = ['index.html', 'before.png', 'after.png', 'report.json']
const dir = 'dist/contribution'
const receipt = 'submission.json'
function git(repo: string, ...args: string[]) {
  return execFileSync('git', ['-C', repo, ...args], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim()
}

function slug(url: string) {
  const m =
    /^(?:https:\/\/github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)([A-Za-z0-9-]+\/[A-Za-z0-9_.-]+?)(?:\.git)?$/.exec(
      url
    )
  if (!m || m[1].split('/')[1].startsWith('.'))
    throw new Error(
      'Use a single github.com SSH or HTTPS URL without embedded credentials for each remote.'
    )
  return m[1]
}

export function contribution(repo: string) {
  const branch = git(repo, 'branch', '--show-current')
  if (!branch || branch === 'main') throw new Error('Prepare a contribution on a branch other than main.')
  if (
    git(repo, 'status', '--porcelain', '--untracked-files=no') ||
    git(repo, 'status', '--porcelain', '--untracked-files=all', '--', 'world')
  )
    throw new Error('Commit the intended world change first. Use a clean checkout for the preview.')
  const remotes = git(repo, 'remote').split('\n')
  const base = commit(repo, remotes.includes('upstream') ? 'refs/remotes/upstream/main' : 'refs/heads/main')
  const head = commit(repo, 'HEAD')
  // One public commit prevents private draft history from hitching a ride.
  if (git(repo, 'show', '--no-patch', '--format=%P', head) !== base)
    throw new Error(
      'Use a single public commit on a new branch from the latest upstream/main. Leave any private history on the original branch.'
    )
  const forkUrl = remotes.includes('origin')
    ? git(repo, 'remote', 'get-url', '--push', '--all', 'origin')
    : ''
  const destination =
    remotes.includes('upstream') && forkUrl
      ? { repo: slug(git(repo, 'remote', 'get-url', '--all', 'upstream')), fork: slug(forkUrl), forkUrl }
      : null
  if (destination && destination.repo.toLowerCase() === destination.fork.toLowerCase())
    throw new Error('origin must point to your fork. upstream must point to the shared repository.')
  return { branch, base, head, destination }
}

type Draft = ReturnType<typeof contribution> & { title: string; body: string }
export function previewId(folder: string, draft: Draft) {
  const hash = createHash('sha256').update(JSON.stringify(draft))
  for (const name of files) {
    const bytes = readFileSync(join(folder, name))
    hash.update(name + ':' + bytes.length + ':').update(bytes)
  }
  return hash.digest('hex').slice(0, 24)
}

export function approved(repo: string, folder: string, id?: string) {
  if (!id || !/^[0-9a-f]{24}$/.test(id))
    throw new Error('Wait for explicit user approval of the preview, then pass --approved <preview-id>.')
  const saved = JSON.parse(readFileSync(join(folder, receipt), 'utf8')) as Draft
  const draft = { ...contribution(repo), title: saved.title, body: saved.body }
  if (previewId(folder, draft) !== id)
    throw new Error('The branch, destination, PR text or preview changed. Prepare and show a new preview.')
  if (!draft.destination)
    throw new Error(
      'Preview only. Configure origin as your fork and upstream as the shared repository, then prepare again.'
    )
  return { ...draft, destination: draft.destination }
}

async function prepare(bodyPath?: string) {
  const ticket = join(dir, receipt)
  if (existsSync(ticket)) unlinkSync(ticket)
  const state = contribution('.')
  const title = git('.', 'show', '--format=%s', '--no-patch', state.head)
  const description = bodyPath
    ? readFileSync(bodyPath, 'utf8').trim()
    : git('.', 'show', '--format=%b', '--no-patch', state.head)
  const result = await review('.', state.base, state.head, dir, join(dir, 'web'))
  await photograph(join(dir, 'index.html'), join(dir, 'after.png'), true)
  await checkWeb(join(dir, 'web'))
  const listing = result.changes.map((c) => '- ' + c.kind + ' ' + c.path).join('\n')
  const body = [
    description || title,
    '## World files\n\n' + listing,
    'Previewed locally against ' + state.base + '.',
  ].join('\n\n')
  const draft = { ...state, title, body }
  const id = previewId(dir, draft)
  writeFileSync(ticket, JSON.stringify(draft, null, 2) + '\n')
  console.log('Local preview', resolve(dir, 'index.html'))
  console.log(title + '\n\n' + body)
  if (!draft.destination) {
    console.log('Local preview only. Set up the fork and upstream before preparing a submittable preview.')
    return
  }
  console.log(
    state.head,
    draft.destination.fork + ':' + state.branch + ' → ' + draft.destination.repo + ':main'
  )
  console.log(
    'Preview ID',
    id,
    '· Show the preview, public text and destination. Wait for the user to approve.'
  )
}

// The ID binds the payload. Only the contributor can grant consent in the agent conversation.
async function submit(id?: string, dryRun = false) {
  const draft = approved('.', dir, id)
  const { repo, fork, forkUrl } = draft.destination
  const payload = JSON.stringify({
    title: draft.title,
    body: draft.body,
    base: 'main',
    head: fork.split('/')[0] + ':' + draft.branch,
    head_repo: fork.split('/')[1],
    maintainer_can_modify: false,
  })
  console.log(draft.head, fork + ':' + draft.branch + ' → ' + repo + ':main')
  if (dryRun) {
    console.log('Dry run. No push or API call.')
    return
  }
  const token = process.env.GH_TOKEN
  if (!token) {
    try {
      execFileSync('gh', ['auth', 'status', '--hostname', 'github.com'], { stdio: 'ignore' })
    } catch {
      throw new Error('Sign in with GitHub CLI or supply GH_TOKEN for PR creation. Nothing was pushed.')
    }
  }
  execFileSync(
    'git',
    ['push', '--no-follow-tags', '--', forkUrl, draft.head + ':refs/heads/' + draft.branch],
    { stdio: 'inherit' }
  )
  const endpoint = 'repos/' + repo + '/pulls'
  let result
  if (token) {
    const response = await fetch('https://api.github.com/' + endpoint, {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(30000),
      headers: {
        Authorization: 'Bearer ' + token,
        'Content-Type': 'application/json',
        Accept: 'application/vnd.github+json',
      },
      body: payload,
    })
    if (!response.ok)
      throw new Error(
        'The fork branch was pushed. PR creation returned HTTP ' +
          response.status +
          '. Check for an existing PR before retrying.'
      )
    result = await response.json()
  } else {
    result = JSON.parse(
      execFileSync(
        'gh',
        ['api', '--hostname', 'github.com', '--method', 'POST', endpoint, '--input', '-'],
        { input: payload, encoding: 'utf8' }
      )
    )
  }
  if (result.head?.sha !== draft.head)
    throw new Error('Unexpected PR head. Inspect the remote branch immediately.')
  console.log(result.html_url)
}

if (import.meta.main) {
  try {
    const [cmd, ...args] = process.argv.slice(2)
    if (cmd === 'prepare') {
      const { values } = parseArgs({ args, options: { 'body-file': { type: 'string' } } })
      await prepare(values['body-file'])
    } else if (cmd === 'submit') {
      const { values } = parseArgs({
        args,
        options: { approved: { type: 'string' }, 'dry-run': { type: 'boolean' } },
      })
      await submit(values.approved, values['dry-run'])
    } else
      throw new Error(
        'Use npm run contribute -- prepare [--body-file tmp/pr.md] or submit --approved <preview-id> [--dry-run]'
      )
  } catch (e) {
    console.error((e as Error).message)
    process.exitCode = 1
  }
}
