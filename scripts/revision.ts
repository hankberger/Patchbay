import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { mkdirSync, writeFileSync } from 'node:fs'
import { limit, validId } from '../src/world.ts'
import type { Change } from '../src/world.ts'
import { checkFile, compile, fileLimit, readSource } from './assets.ts'
import type { Source } from './assets.ts'
import { writePage, embed } from './bundle.ts'

function git(repo: string, args: string[], maxBuffer = 512 * 1024) {
  return execFileSync('git', ['-C', repo, ...args], { maxBuffer, stdio: ['ignore', 'pipe', 'pipe'] })
}
export function commit(repo: string, ref: string) {
  try {
    return git(repo, ['rev-parse', '--verify', '--end-of-options', ref + '^{commit}'])
      .toString()
      .trim()
  } catch {
    throw new Error(
      'Cannot resolve Git revision ' + JSON.stringify(ref) + '. Fetch main or pass a commit SHA.'
    )
  }
}

// Resolve regular blobs from Git. No checkout, user-defined filters or imports from the candidate.
export function sourceAt(repo: string, ref: string): Source {
  const sha = commit(repo, ref)
  const tree = git(repo, ['ls-tree', '-rz', '--full-tree', sha, '--', 'world/'])
    .toString()
    .split('\0')
    .filter(Boolean)
  const files: Source = new Map()
  let total = 0
  for (const line of tree) {
    const entry = /^100644 blob ([0-9a-f]{40,64})\tworld\/(.+)$/.exec(line)
    if (!entry) throw new Error('Use only regular non-executable world files')
    const [, oid, file] = entry
    fileLimit(file)
    const size = Number(git(repo, ['cat-file', '-s', oid]))
    checkFile(file, size)
    if ((total += size) > limit.total) throw new Error('World files exceed 96 MiB')
    files.set(file, git(repo, ['cat-file', 'blob', oid], size + 1))
  }
  return files
}
export function diff(a: Source, b: Source): Change[] {
  const changes: Change[] = []
  for (const file of [...new Set([...a.keys(), ...b.keys()])].sort()) {
    if (file === '.gitkeep') continue
    const old = a.get(file),
      next = b.get(file)
    if (!old || !next || !old.equals(next))
      changes.push({ path: 'world/' + file, kind: old ? (next ? 'changed' : 'removed') : 'added' })
  }
  return changes
}
export function compare(repo: string, baseRef: string, headRef: string) {
  const base = commit(repo, baseRef),
    head = commit(repo, headRef)
  try {
    git(repo, ['merge-base', '--is-ancestor', base, head])
  } catch {
    throw new Error('Merge the latest base into the candidate first. The base must be an ancestor.')
  }
  const paths = git(repo, ['diff', '--no-ext-diff', '--no-renames', '--name-only', '-z', base, head])
    .toString()
    .split('\0')
    .filter(Boolean)
  for (const path of paths) {
    if (!path.startsWith('world/') || path === 'world/.gitkeep')
      throw new Error(
        'Community content reviews accept changes inside world/ only. Submit engine changes separately.'
      )
    fileLimit(path.slice(6))
  }
  const old = sourceAt(repo, base),
    next = sourceAt(repo, head)
  const changes = diff(old, next)
  if (!changes.length) throw new Error('No world changes detected')
  return { base, head, old, next, changes }
}
export async function preview(dir: string, old: Source, next: Source, focus?: string) {
  const changes = diff(old, next)
  const before = await compile(old),
    after = await compile(next)
  const affected = [...new Set(changes.map((c) => c.path.slice(6).split('.')[0]).filter(validId))]
  const selected =
    focus ??
    (affected.length === 1 &&
    !changes.some((c) => c.path.startsWith('world/view.') || c.path.startsWith('world/sky.'))
      ? affected[0]
      : undefined)
  if (selected && ![...before.scene.layers, ...after.scene.layers].some((l) => l.id === selected))
    throw new Error('Unknown layer ' + selected)
  mkdirSync(dir, { recursive: true })
  await writePage(
    {
      host: 'review',
      scene: after.scene,
      before: before.scene,
      files: embed(before.files, after.files),
      changes,
      focus: selected,
    },
    join(dir, 'index.html')
  )
  return {
    changes,
    before: { version: before.scene.version, layers: before.scene.layers.length, ...before.stats },
    after: { version: after.scene.version, layers: after.scene.layers.length, ...after.stats },
  }
}
export async function review(repo: string, baseRef: string, headRef: string, dir: string) {
  const { base, head, old, next } = compare(repo, baseRef, headRef)
  const report = { base, head, ...(await preview(dir, old, next)) }
  writeFileSync(join(dir, 'report.json'), JSON.stringify(report, null, 2) + '\n')
  return report
}
export async function localPreview(dir: string, base?: string, focus?: string) {
  let old: Source = new Map()
  if (!base) {
    try {
      commit('.', 'main')
      base = 'main'
    } catch {
      console.log('No local main. Comparing to an empty world.')
    }
  }
  if (base) old = sourceAt('.', base)
  return preview(dir, old, readSource(), focus)
}
