import { strToU8, zipSync } from 'fflate'
import { $, action, actions, el, notify, row } from './dom.ts'
import { inspectGLB } from './glb.ts'
import { limit, slugify, validId, validVec } from './world.ts'
import type { Vec, Metadata } from './world.ts'
import type { WorldView } from './view.ts'

export type Draft = {
  data: Uint8Array<ArrayBuffer>
  id: string
  credit: string
  position: Vec
  rotation: Vec
  scale: number
  triangles: number
}
export async function openFile(file: File, view: WorldView) {
  if (!file.name.toLowerCase().endsWith('.glb') || file.size > limit.glb)
    throw new Error('Choose a self-contained .glb file up to 32 MiB.')
  const data = new Uint8Array(await file.arrayBuffer())
  const { stats } = inspectGLB(data)
  let id = slugify(file.name)
  if (!validId(id)) id = 'layer'
  while (view.current.layers.some((l) => l.id === id))
    id = id.slice(0, 70) + '-' + Math.floor(100000 + Math.random() * 900000)
  const draft: Draft = {
    data,
    id,
    position: view.pose().target,
    rotation: [0, 0, 0],
    scale: 1,
    credit: '',
    triangles: stats.triangles,
  }
  await view.draft(data.buffer, draft)
  return draft
}
export function vectorFields(name: string, value: Vec, change: (v: Vec) => void) {
  const wrap = el('div', undefined, 'vector')
  const controls = ['X', 'Y', 'Z'].map((axis, i) => {
    const label = el('label', axis)
    const input = el('input')
    input.type = 'number'
    input.step = 'any'
    input.min = '-10000000'
    input.max = '10000000'
    input.required = true
    input.setAttribute('aria-label', name + ' ' + axis)
    input.value = String(value[i])
    input.oninput = () => {
      const v = controls.map((c) => c.valueAsNumber)
      if (validVec(v)) change(v)
    }
    label.append(input)
    wrap.append(label)
    return input
  })
  return wrap
}
export function mountDraft(
  d: Draft,
  view: WorldView,
  events: { place: () => void; discard: () => void; brief: () => void }
) {
  const title = el('label', 'Layer ID')
  const name = el('input')
  name.value = d.id
  name.maxLength = 80
  name.required = true
  name.oninput = () => {
    d.id = name.value.trim()
    name.setCustomValidity('')
  }
  title.append(name)
  const by = el('label', 'Credit (optional)')
  const who = el('input')
  who.maxLength = 100
  who.value = d.credit
  who.oninput = () => {
    d.credit = who.value.trim()
    who.setCustomValidity('')
  }
  by.append(who)
  const p = vectorFields('Position', d.position, (v) => {
    d.position = v
    view.place(d)
  })
  const r = vectorFields('Rotation', d.rotation, (v) => {
    d.rotation = v
    view.place(d)
  })
  const scale = el('label', 'Scale')
  const s = el('input')
  s.type = 'number'
  s.step = 'any'
  s.required = true
  s.max = '1000000'
  s.min = '0.00000001'
  s.value = String(d.scale)
  s.oninput = () => {
    if (s.checkValidity()) {
      d.scale = s.valueAsNumber
      view.place(d)
    }
  }
  scale.append(s)
  function download() {
    if (!validId(d.id))
      name.setCustomValidity(
        'Use a lowercase ID with numbers, hyphens and underscores. Choose a different ID from view or sky.'
      )
    if (view.current.layers.some((l) => l.id === d.id)) name.setCustomValidity('Choose a new layer ID.')
    if (/[<>\p{Cc}\p{Cs}\p{Zl}\p{Zp}]/u.test(d.credit)) who.setCustomValidity('Use a plain-text credit.')
    for (const input of $('body').querySelectorAll('input')) if (!input.reportValidity()) return
    const meta: Metadata = { position: d.position, rotation: d.rotation, scale: d.scale }
    if (d.credit) meta.credits = [d.credit]
    const zip = zipSync(
      {
        ['world/' + d.id + '.glb']: d.data,
        ['world/' + d.id + '.json']: strToU8(JSON.stringify(meta, null, 2) + '\n'),
      },
      { level: 0 }
    )
    const url = URL.createObjectURL(new Blob([new Uint8Array(zip)], { type: 'application/zip' }))
    const a = el('a')
    a.href = url
    a.download = d.id + '.zip'
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 30000)
    notify('Extract the ZIP into your fork, run npm run check and open a PR.', 6500)
  }
  $('body').append(
    el('p', 'Only you can see this preview. Your GLB stays on this device.'),
    el(
      'small',
      d.triangles.toLocaleString() + ' triangles · ' + (d.data.byteLength / 1048576).toFixed(2) + ' MiB'
    ),
    title,
    by,
    row(el('h3', 'Position · m'), action('Pick point', events.place, 'quiet', 'target')),
    p,
    el('h3', 'Rotation · degrees'),
    r,
    scale,
    actions(
      action('Frame model', () => view.frame(view.draftId)),
      action('Frame all', () => view.frame())
    ),
    el('hr'),
    action('Download PR files', download, 'primary'),
    el(
      'p',
      'The ZIP contains the original GLB and its placement. Extract it in your fork and submit both files.'
    ),
    action('Copy agent prompt', events.brief, undefined, 'terminal'),
    action('Discard preview', events.discard, 'subtle')
  )
}
