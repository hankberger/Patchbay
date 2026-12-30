import { execFileSync } from 'node:child_process'
import { readWeb, writeChunks } from './web.ts'

// Convert only the tested web output. A content PR builds from a Git merge
// revision, so reading world/ here would accidentally package the base scene.
const headers = `/*
  X-Content-Type-Options: nosniff
  Referrer-Policy: no-referrer
  Content-Security-Policy: default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; connect-src 'self' blob:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'
/
  Cache-Control: no-cache
/revision.json
  Cache-Control: no-cache
/content/*
  Content-Type: application/octet-stream
  Cache-Control: public, max-age=31536000, immutable
  Cross-Origin-Resource-Policy: same-origin
`

export function buildRevision(
  env: NodeJS.ProcessEnv = process.env,
  checkout = () =>
    execFileSync('git', ['rev-parse', '--verify', 'HEAD^{commit}'], { encoding: 'utf8' }).trim()
) {
  // The initial Workers Builds deployment can supply a branch name in the SHA
  // field. Resolve that checkout locally, never by looking up a moving branch.
  const sha = /^[0-9a-f]{40}$/
  if (!env.GITHUB_SHA && !env.WORKERS_CI_COMMIT_SHA && !env.WORKERS_CI) return 'local'
  const revision =
    env.GITHUB_SHA ||
    (env.WORKERS_CI_COMMIT_SHA && sha.test(env.WORKERS_CI_COMMIT_SHA)
      ? env.WORKERS_CI_COMMIT_SHA
      : checkout())
  if (!sha.test(revision)) throw new Error('Expected a full Git revision for this release')
  return revision
}

export function workerAssets(source = 'dist/web', output = 'dist/worker') {
  const { html, data, files, manifest } = readWeb(source)
  const live = html.replace(manifest, () =>
    JSON.stringify({ ...data, host: 'live' }).replaceAll('<', '\\u003c')
  )
  const release = {
    version: data.scene.version,
    assets: files.size,
    revision: buildRevision(),
  }
  writeChunks(output, live, files, { _headers: headers, 'revision.json': JSON.stringify(release) })
  console.log('Worker assets · ' + release.version + ' · ' + files.size + ' assets in ' + output)
  return release
}

if (import.meta.main) workerAssets()
