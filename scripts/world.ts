import { lstatSync, mkdirSync, readFileSync, writeFileSync, existsSync, unlinkSync } from 'node:fs'
import { basename, extname, resolve } from 'node:path'
import { z } from 'zod'
import { brief, slugify, validId, validVec } from '../src/world.ts'
import { compile, metadata, readSource, readWorld, report, settings, checkFile } from './assets.ts'
import { repositoryUrl, writePage, embed } from './bundle.ts'
import { localPreview } from './revision.ts'

const [command = 'help', ...args] = process.argv.slice(2)
const first = args[0]?.startsWith('--') ? undefined : args[0]
function option(name: string) {
  const i = args.indexOf('--' + name)
  if (i === -1) return
  const v = args[i + 1]
  if (!v || v.startsWith('--')) throw new Error('Missing value for --' + name)
  return v
}
function vector(key: string) {
  const s = option(key)
  if (s === undefined) return
  const v = s.split(',').map(Number)
  if (!validVec(v) || s.split(',').some((x) => !x.trim()))
    throw new Error('Use three comma-separated coordinates for --' + key)
  return v
}
async function cli() {
  if (command === 'help') {
    console.log(
      [
        'Patchbay · npm run world -- <command>',
        '  list / check            List the scene or validate it, including every layer',
        '  brief [--at x,y,z]      Copy a starting prompt for a coding agent',
        '  add path.glb            Import a GLB or USDA. All options are optional',
        '    --id name --title "..." --by "..." --at x,y,z --rotate x,y,z --scale n --license "..."',
        '  preview [id]            Compare the worktree with main or --base <ref> in dist/preview/',
        '  photo [id]              Capture the world or a layer in dist/',
        '  build                   Save a standalone world in dist/index.html',
        '  web [--smoke]           Build dist/web with separate assets and optionally test it in Chromium',
        '  usd                     Export static USD geometry layers in dist/usd/',
        '  schema                  Regenerate metadata and view schemas',
      ].join('\n')
    )
    return
  }
  if (command === 'schema' || command === 'check') {
    for (const [name, schema] of [
      ['layer', metadata],
      ['view', settings],
    ] as const) {
      const file = 'docs/' + name + '.schema.json'
      const data = JSON.stringify(z.toJSONSchema(schema), null, 2) + '\n'
      if (command === 'schema') writeFileSync(file, data)
      else if (readFileSync(file, 'utf8').replaceAll('\r', '') !== data)
        throw new Error('Schema outdated: ' + file)
    }
    if (command === 'schema') return
  }
  if (command === 'brief') {
    console.log(brief(repositoryUrl(), vector('at')))
    return
  }
  if (command === 'add') {
    if (!first) throw new Error('Provide a local .glb or .usda file')
    const id = option('id') ?? slugify(basename(first)),
      ext = extname(first).toLowerCase()
    if (!validId(id) || !['.glb', '.usda'].includes(ext))
      throw new Error('Use a lowercase ID and a .glb or .usda file')
    const source = readSource()
    for (const ext of ['.json', '.glb', '.usda'])
      if (source.has(id + ext)) throw new Error('This ID already exists. Choose another with --id.')
    const by = option('by')
    const meta = metadata.parse({
      position: vector('at'),
      rotation: vector('rotate'),
      scale: option('scale') === undefined ? undefined : Number(option('scale')),
      title: option('title'),
      credits: by ? [by] : undefined,
      license: option('license'),
    })
    const info = JSON.stringify(meta, null, 2)
    const input = lstatSync(first)
    if (!input.isFile()) throw new Error('Choose a regular local file')
    checkFile(id + ext, input.size)
    const data = readFileSync(first)
    source.set(id + ext, data)
    if (info !== '{}') source.set(id + '.json', Buffer.from(info + '\n'))
    const built = await compile(source)
    const dest = 'world/' + id
    writeFileSync(dest + ext, data, { flag: 'wx' })
    try {
      if (info !== '{}') writeFileSync(dest + '.json', info + '\n', { flag: 'wx' })
    } catch (e) {
      unlinkSync(dest + ext)
      throw e
    }
    report(built)
    return
  }
  if (command === 'preview') {
    const result = await localPreview('dist/preview', option('base'), first)
    console.log(result.changes.length + ' changes · open ' + resolve('dist/preview/index.html'))
    return
  }
  const compiled = await readWorld()
  const { scene, files } = compiled
  switch (command) {
    case 'list':
    case 'check':
      report(compiled)
      break
    case 'build':
      await writePage({ scene, host: 'offline', files: embed(files) })
      break
    case 'web': {
      const { writeWeb } = await import('./web.ts')
      await writeWeb(compiled)
      if (args.includes('--smoke')) {
        const { checkWeb } = await import('./check-web.ts')
        await checkWeb('dist/web')
      }
      break
    }
    case 'photo': {
      if (first && !scene.layers.some((l) => l.id === first)) throw new Error('Unknown layer ' + first)
      const prefix = 'dist/' + (first ?? 'world')
      await writePage({ scene, host: 'offline', focus: first, files: embed(files) }, prefix + '.html')
      const { photograph } = await import('./snapshot.ts')
      await photograph(prefix + '.html', prefix + '.png')
      break
    }
    case 'usd': {
      const { exportUsd } = await import('./usd.ts')
      mkdirSync('dist/usd', { recursive: true })
      await exportUsd(compiled, 'dist/usd')
      break
    }
    default:
      throw new Error('Unknown command. Try npm run world -- help.')
  }
}
try {
  await cli()
} catch (e) {
  console.error((e as Error).message)
  if (!existsSync('world')) console.error('Run from the repository root.')
  process.exitCode = 1
}
