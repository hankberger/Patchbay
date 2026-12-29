import { appendFileSync } from 'node:fs'
import { review } from './revision.ts'
import { photograph } from './snapshot.ts'

const args = process.argv.slice(2)
const [base = 'main', head = 'HEAD'] = args.filter((a) => !a.startsWith('--'))
const dir = 'dist/review'
try {
  const r = await review('.', base, head, dir)
  console.log(r.changes.map((c) => c.kind + ' ' + c.path).join('\n'))
  if (args.includes('--photos')) await photograph(dir + '/index.html', dir + '/after.png', true)
  if (process.env.GITHUB_STEP_SUMMARY) {
    const summary = [
      '## Patchbay · world review',
      '',
      r.before.layers +
        ' → ' +
        r.after.layers +
        ' layers · ' +
        r.before.triangles +
        ' → ' +
        r.after.triangles +
        ' triangles',
      '',
      ...r.changes.slice(0, 100).map((c) => '- ' + c.kind + ' ' + c.path),
      '',
      'Download **world-review**, extract it and open **index.html**. Switch between Before and After, inspect the credits and review the changes with other contributors.',
      '',
    ]
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary.join('\n'))
  }
} catch (e) {
  console.error((e as Error).message)
  process.exitCode = 1
}
