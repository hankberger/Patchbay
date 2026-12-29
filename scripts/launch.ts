// Windows double-click entry point. It always binds only to loopback.
import { spawn } from 'node:child_process'
const port = Number(process.env.PORT || 4173)
const url = 'http://127.0.0.1:' + port + '/'
let open = false
try {
  const res = await fetch(url + 'healthz', { signal: AbortSignal.timeout(1000) })
  const info = await res.json()
  open = res.ok && info.app === 'Patchbay' && info.protocol === 2
} catch {
  /* Nothing listening yet. */
}
if (!open) {
  process.env.HOST = '127.0.0.1'
  process.env.PORT = String(port)
  await import('./serve.ts')
  console.log('Keep this window open. Press Ctrl+C to stop the server.')
}
spawn('explorer.exe', [url], { detached: true, stdio: 'ignore', windowsHide: true }).unref()
