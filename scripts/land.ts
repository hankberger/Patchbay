// Runs only from the trusted default branch, without any npm dependencies.
// Never execute or interpolate PR text, files or artifacts in this job.
import { readFileSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'
import { validId } from '../src/world.ts'

type Repo = { id: number; full_name: string }
type Run = {
  path: string
  event: string
  conclusion: string
  head_repository: Repo | null
  head_sha: string
  head_branch: string
}
type Pr = {
  number: number
  state: string
  draft: boolean
  changed_files: number
  base: { ref: string; repo: Repo; sha: string }
  head: { ref: string; repo: Repo | null; sha: string }
}
type File = { filename: string; previous_filename?: string; status: string }
type Rule = {
  type: string
  parameters?: {
    required_approving_review_count?: number
    dismiss_stale_reviews_on_push?: boolean
    require_last_push_approval?: boolean
    strict_required_status_checks_policy?: boolean
    required_status_checks?: { context: string; integration_id: number }[]
  }
}
type Api = (path: string, method?: 'GET' | 'POST' | 'PUT', payload?: object) => Promise<unknown>

function isWorldFile(path: string) {
  if (['world/view.json', 'world/sky.png', 'world/sky.jpg'].includes(path)) return true
  const match = /^world\/([a-z0-9_-]+)\.(glb|usda|json)$/.exec(path)
  return !!match && validId(match[1])
}
export function contentOnly(files: File[], expected: number) {
  return (
    expected > 0 &&
    files.length === expected &&
    new Set(files.map((f) => f.filename)).size === expected &&
    files.every(
      (f) =>
        isWorldFile(f.filename) &&
        ['added', 'modified', 'removed', 'renamed', 'changed', 'copied'].includes(f.status) &&
        (f.previous_filename === undefined || isWorldFile(f.previous_filename)) &&
        (f.status !== 'renamed' || !!f.previous_filename)
    )
  )
}
export function mergePolicy(rules: Rule[]) {
  const approval = rules.some(
    (r) =>
      r.type === 'pull_request' &&
      (r.parameters?.required_approving_review_count ?? 0) >= 1 &&
      r.parameters?.dismiss_stale_reviews_on_push &&
      r.parameters.require_last_push_approval
  )
  const gate = rules.filter(
    (r) =>
      r.type === 'required_status_checks' &&
      r.parameters?.required_status_checks?.some(
        (c) => c.context === 'Patchbay gate' && c.integration_id === 15368
      )
  )
  const queued = rules.some((r) => r.type === 'merge_queue')
  if (
    !approval ||
    !gate.length ||
    (!queued && !gate.some((r) => r.parameters?.strict_required_status_checks_policy))
  )
    throw new Error(
      'Missing active main protection. Require the Patchbay gate, stale review dismissal, last push approval and a queue or strict checks.'
    )
  return queued ? 'queue' : 'strict'
}

export async function land(repo: string, run: Run, api: Api) {
  const sha = run.head_sha
  const fork = run.head_repository
  if (
    run.event !== 'pull_request' ||
    run.conclusion !== 'success' ||
    run.path !== '.github/workflows/world.yml' ||
    !fork ||
    !run.head_branch ||
    !/^[a-f0-9]{40}$/.test(sha)
  )
    return 'No successful Patchbay pull request run'
  // Fork workflow_run payloads can have an empty pull_requests array.
  const query = new URLSearchParams({
    state: 'open',
    base: 'main',
    head: fork.full_name.split('/')[0] + ':' + run.head_branch,
  })
  const matches = (p: Pr) =>
    p.base.repo.full_name === repo &&
    p.base.ref === 'main' &&
    p.state === 'open' &&
    p.draft === false &&
    p.head.repo?.id === fork.id &&
    p.head.ref === run.head_branch &&
    p.head.sha === sha
  const candidates = ((await api('/pulls?' + query)) as Pr[]).filter(matches)
  if (candidates.length !== 1 || !Number.isSafeInteger(candidates[0].number))
    return 'No unique current PR for this run'
  const path = '/pulls/' + candidates[0].number
  const pr = (await api(path)) as Pr
  if (
    !matches(pr) ||
    !Number.isSafeInteger(pr.changed_files) ||
    pr.changed_files < 1 ||
    pr.changed_files > 3000
  )
    return 'PR changed or file list unavailable'
  const files: File[] = []
  for (let page = 1; page <= Math.ceil(pr.changed_files / 100); page++) {
    files.push(...((await api(path + '/files?per_page=100&page=' + page)) as File[]))
  }
  if (!contentOnly(files, pr.changed_files)) return 'Outside world content. Leave for maintainer review.'
  const policy = mergePolicy((await api('/rules/branches/main?per_page=100')) as Rule[])
  const current = (await api(path)) as Pr
  if (!matches(current) || current.base.sha !== pr.base.sha || current.changed_files !== pr.changed_files)
    return 'PR changed during classification'
  // Pin both writes. GitHub still enforces the required job, queue, reviews and conflicts.
  await api(path + '/reviews', 'POST', {
    event: 'APPROVE',
    commit_id: sha,
    body: 'Automated world data review. Patchbay gate passed on this revision.',
  })
  if (policy === 'strict') {
    const result = (await api(path + '/merge', 'PUT', { sha, merge_method: 'squash' })) as {
      merged: boolean
    }
    if (!result.merged) throw new Error('Protected merge did not complete. Check main and the PR status.')
    return 'Merged through strict checks'
  }
  type Status = { status: string; uuid?: string; details?: { uuid?: string } }
  let response = (await api(path + '/merge-async', 'PUT', { sha, merge_action: 'merge_queue' })) as Status
  const uuid = response.uuid ?? response.details?.uuid
  if (response.status === 'pending' && uuid && /^[a-f0-9-]+$/i.test(uuid)) {
    for (let i = 0; i < 25 && response.status === 'pending'; i++) {
      await delay(2000)
      response = (await api(path + '/merge-async/' + uuid)) as Status
    }
  }
  if (response.status !== 'enqueued' && response.status !== 'merged')
    throw new Error('Queue admission unconfirmed. Check the protected PR. Status ' + response.status)
  return 'Protected PR ' + response.status
}

if (import.meta.main) {
  const repo = process.env.GITHUB_REPOSITORY!
  const event = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH!, 'utf8'))
  const token = process.env.PATCHBAY_APP_TOKEN
  if (
    !token ||
    event.repository.full_name !== repo ||
    event.repository.default_branch !== 'main' ||
    process.env.GITHUB_EVENT_NAME !== 'workflow_run' ||
    process.env.GITHUB_REF !== 'refs/heads/main'
  )
    throw new Error('Expected a trusted workflow_run on main with a repository app token')
  console.log(
    await land(repo, event.workflow_run, async (path, method = 'GET', body) => {
      const res = await fetch('https://api.github.com/repos/' + repo + path, {
        method,
        redirect: 'error',
        signal: AbortSignal.timeout(20000),
        headers: {
          Authorization: 'Bearer ' + token,
          Accept: 'application/vnd.github+json',
          'Content-Type': 'application/json',
          'X-GitHub-Api-Version': '2026-03-10',
        },
        body: body && JSON.stringify(body),
      })
      if (!res.ok)
        throw new Error(
          'GitHub refused ' + method + ' ' + path.split('?')[0] + ' (HTTP ' + res.status + ')'
        )
      return res.json()
    })
  )
}
