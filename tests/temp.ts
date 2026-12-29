import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import type { TestContext } from 'node:test'

/** Remove only the unique scratch directory allocated by this invocation. */
export function scratch(parent = tmpdir()) {
  const root = resolve(parent)
  mkdirSync(root, { recursive: true })
  const path = mkdtempSync(join(root, 'patchbay-test-'))
  const cleanup = () => {
    if (dirname(resolve(path)) !== root || !basename(path).startsWith('patchbay-test-'))
      throw new Error('Unexpected test directory')
    rmSync(path, { recursive: true, force: true, maxRetries: 4, retryDelay: 150 })
  }
  return { path, cleanup }
}
export function workspace(t: TestContext) {
  const temp = scratch()
  t.after(temp.cleanup)
  return temp.path
}
