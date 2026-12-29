import { appendFileSync } from 'node:fs'
import { review } from './revision.ts'
import { photograph } from './snapshot.ts'
import { checkWeb } from './check-web.ts'
import { openingLimit } from '../src/world.ts'

const args = process.argv.slice(2)
const [base = 'main', head = 'HEAD'] = args.filter((a) => !a.startsWith('--'))
const dir = 'dist/review'
try {
  const web = args.includes('--web') ? 'dist/web' : undefined
  const r = await review('.', base, head, dir, web)
  console.log(r.changes.map((c) => c.kind + ' ' + c.path).join('\n'))
  if (args.includes('--photos')) await photograph(dir + '/index.html', dir + '/after.png', true)
  if (web) await checkWeb(web)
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
      '| Opening view | Before | After | Limit |',
      '| --- | ---: | ---: | ---: |',
      ...(Object.keys(openingLimit) as (keyof typeof openingLimit)[]).map(
        (k) =>
          '| ' +
          k +
          ' | ' +
          r.before.opening[k] +
          ' | ' +
          r.after.opening[k] +
          ' | ' +
          openingLimit[k] +
          ' |'
      ),
      '',
      ...r.changes.slice(0, 100).map((c) => '- ' + c.kind + ' ' + c.path),
      '',
      'Download **world-review** and open **index.html** to compare revisions offline. See **report.json** for both full scenes and their opening budgets.',
      '',
    ]
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary.join('\n'))
  }
} catch (e) {
  console.error((e as Error).message)
  process.exitCode = 1
}
