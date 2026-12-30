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

export function workerAssets(source = 'dist/web', output = 'dist/worker') {
  const { html, data, files } = readWeb(source)
  const manifest = '<script type="application/json" id="data">{"host":"static",'
  if (!html.includes(manifest)) throw new Error('Expected a static viewer')
  const live = html.replace(manifest, manifest.replace('"static"', '"live"'))
  const release = {
    version: data.scene.version,
    assets: files.size,
    revision: process.env.GITHUB_SHA || process.env.WORKERS_CI_COMMIT_SHA || 'local',
  }
  writeChunks(output, live, files, { _headers: headers, 'revision.json': JSON.stringify(release) })
  console.log('Worker assets · ' + release.version + ' · ' + files.size + ' assets in ' + output)
  return release
}

if (import.meta.main) workerAssets()
