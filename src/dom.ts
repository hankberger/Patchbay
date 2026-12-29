import { validVec } from './world.ts'
import type { Vec } from './world.ts'

export function $(id: string) {
  return document.getElementById(id)!
}
export function button(action: string) {
  return document.querySelector<HTMLButtonElement>('[data-action="' + action + '"]')!
}
export function el<K extends keyof HTMLElementTagNameMap>(tag: K, text?: string, cls?: string) {
  const node = document.createElement(tag)
  if (text !== undefined) node.textContent = text
  if (cls) node.className = cls
  return node
}
const icons = {
  terminal: 'M4 5l7 7-7 7M13 19h7',
  plus: 'M5 12h14M12 5v14',
  x: 'M5 5l14 14M5 19L19 5',
  next: 'M9 5l7 7-7 7',
  layers: 'M2 7l10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5',
  changes:
    'M9 4a2 2 0 1 1-4 0a2 2 0 1 1 4 0M9 20a2 2 0 1 1-4 0a2 2 0 1 1 4 0M20 20a2 2 0 1 1-4 0a2 2 0 1 1 4 0M7 6v12M18 18V8q0-4-4-4h-2m3-3-3 3 3 3',
  link: 'M9 15l6-6M10 7l2-2a5 5 0 0 1 7 7l-2 2M7 10l-2 2a5 5 0 0 0 7 7l2-2',
  target: 'M20 12a8 8 0 1 1-16 0a8 8 0 1 1 16 0M12 1v6m0 10v6M1 12h6m10 0h6',
  home: 'M3 10l9-7 9 7v10H3zM10 20v-7h4v7',
  grid: 'M3 3h18v18H3zM3 9h18M3 15h18M9 3v18M15 3v18',
  frame: 'M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5M8 8h8v8H8z',
  expand: 'M4 10V4h6m4 0h6v6m0 4v6h-6M4 14v6h6',
  help: 'M22 12a10 10 0 1 1-20 0a10 10 0 1 1 20 0M9.2 9a2.8 2.8 0 1 1 4.5 2.3Q12 12.5 12 14m0 3v.2',
  visible: 'M2 12q10-16 20 0-10 16-20 0zM15 12a3 3 0 1 1-6 0a3 3 0 1 1 6 0',
  hidden: 'M3 3l18 18M9 5q7-2 13 7l-3 4M5 8l-3 4q6 9 14 7M10 10a3 3 0 0 0 4 4',
}
export function icon(name: keyof typeof icons) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  svg.setAttribute('aria-hidden', 'true')
  svg.setAttribute('viewBox', '0 0 24 24')
  const path = document.createElementNS(svg.namespaceURI, 'path')
  path.setAttribute('d', icons[name])
  svg.append(path)
  return svg
}
export function setupIcons() {
  for (const i of document.querySelectorAll<HTMLElement>('[data-icon]'))
    i.append(icon(i.dataset.icon as keyof typeof icons))
}
export function action(title: string, run: () => void, cls?: string, img?: keyof typeof icons) {
  const b = el('button', title, cls)
  if (img) b.prepend(icon(img))
  b.onclick = run
  return b
}
export function link(title: string, url: string) {
  const a = el('a', title, 'button')
  a.href = url
  a.target = '_blank'
  a.rel = 'noopener noreferrer'
  return a
}
export function row(...items: HTMLElement[]) {
  const line = el('div', undefined, 'row')
  line.append(...items)
  return line
}
export function actions(...items: HTMLElement[]) {
  const line = row(...items)
  line.className = 'actions'
  return line
}
let pending = 0
export function notify(text: string, ms = 3200) {
  $('toast').hidden = false
  $('toast').textContent = text
  clearTimeout(pending)
  pending = window.setTimeout(() => {
    $('toast').hidden = true
  }, ms)
}
export async function copy(text: string, message: string) {
  try {
    await navigator.clipboard.writeText(text)
    notify(message)
    return
  } catch {
    const buf = el('textarea')
    buf.value = text
    buf.style.position = 'absolute'
    buf.style.top = '-999px'
    document.body.append(buf)
    buf.select()
    let ok = false
    try {
      ok = document.execCommand('copy')
    } finally {
      buf.remove()
    }
    if (ok) notify(message)
    else window.prompt('Copy this text', text)
  }
}
export function fail(e: unknown) {
  $('busy').hidden = true
  $('failure').textContent = e instanceof Error ? e.message : String(e)
  $('failure').hidden = false
  document.body.dataset.ready = 'error'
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
