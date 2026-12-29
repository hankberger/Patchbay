import {
  $,
  button,
  el,
  action,
  actions,
  row,
  link,
  copy,
  notify,
  fail,
  setupIcons,
  icon,
  vectorFields,
} from './dom.ts'
import { brief, validPose } from './world.ts'
import type { CameraPose, Vec, Visitor, World } from './world.ts'
import { WorldView } from './view.ts'
import { connect } from './live.ts'

async function main() {
  const world = JSON.parse($('data').textContent!) as World
  $('data').remove()
  const review = world.host === 'review',
    live = world.host === 'live'
  const canvas = $('space') as HTMLCanvasElement
  const view = new WorldView(canvas, $('guide') as HTMLCanvasElement, world)
  view.streamError = fail
  let people: Visitor[] = [],
    mine = 0,
    panel = '',
    selected = '',
    mode = 'after',
    loading = true,
    clean = false
  let userGuides: boolean | undefined
  const body = $('body'),
    repo = world.repository
  const hasArt = () => !!(view.current.layers.length || view.current.sky || view.current.view.background)
  const poseFromLink = () => {
    const values = new URLSearchParams(location.hash.slice(1)).get('view')?.split(',').map(Number)
    const p = { eye: values?.slice(0, 3), target: values?.slice(3) }
    return validPose(p) ? p : undefined
  }
  const share = () => {
    const p = view.pose()
    const url = new URL(location.href)
    url.hash = 'view=' + [...p.eye, ...p.target].join(',')
    return copy(url.href, 'View link copied.')
  }
  const setGuides = (on: boolean) => {
    view.guides(on)
    button('grid').setAttribute('aria-pressed', String(on))
  }
  const refresh = () => {
    const art = hasArt()
    $('count').textContent = String(view.current.layers.length)
    $('empty').hidden = art || loading || review
    $('reviewNote').hidden = !review || art || loading
    $('contribute').hidden = review || !art
    document.body.classList.toggle('art', art)
    setGuides(userGuides ?? (!art && !review))
  }
  const cameras = () => {
    if (panel !== 'people') return
    const list = $('visitors')
    if (!list) return
    const others = people.filter((p) => p.id !== mine)
    if (list.dataset.ids === others.map((p) => p.id + '-' + !!p.camera).join(',')) return
    list.dataset.ids = others.map((p) => p.id + '-' + !!p.camera).join(',')
    list.replaceChildren()
    if (!others.length) list.append(el('p', 'You’re the only visitor here.'))
    for (const other of others) {
      const b = action('Join view', () => {
        const camera = people.find((p) => p.id === other.id)?.camera
        if (camera) {
          view.go(camera)
          close()
        }
      })
      b.disabled = !other.camera
      list.append(row(el('span', 'Visitor ' + other.id), b))
    }
  }
  function presence(all: Visitor[], id: number) {
    people = all
    mine = id
    $('online').textContent = id ? all.length + ' online' : 'Connecting…'
    $('status').classList.toggle('on', !!id)
    cameras()
  }
  const broadcast = connect(world, presence)
  view.moved = () => {
    const p = view.pose()
    $('coords').replaceChildren(
      ...p.target.map((coord, i) => {
        const span = el('span', String(+coord.toFixed(2)))
        span.prepend(el('b', 'XYZ'[i]))
        return span
      })
    )
    if (!loading) broadcast(p)
    if (panel === 'contribute') {
      const box = body.querySelector('textarea')
      if (box) box.value = prompt()
    }
  }
  function close() {
    panel = ''
    $('drawer').hidden = true
    body.replaceChildren()
    document.body.classList.remove('drawer')
    canvas.focus({ preventScroll: true })
  }
  function begin(name: string, title: string) {
    panel = name
    $('heading').textContent = title
    body.replaceChildren()
    $('drawer').hidden = false
    $('drawer').scrollTop = 0
    document.body.classList.add('drawer')
    button('close').focus({ preventScroll: true })
  }
  const selectedLayer = () => view.current.layers.find((l) => l.id === selected)
  const prompt = () => brief(repo, view.pose().target, selectedLayer()?.id)
  const copyPrompt = () =>
    copy(prompt(), 'Prompt copied. Paste it into your coding agent and add your idea.')
  function contribute() {
    if (review) return
    begin('contribute', 'Build with your agent')
    const code = el('textarea')
    code.value = prompt()
    code.readOnly = true
    code.setAttribute('aria-label', 'Agent prompt')
    body.append(
      el(
        'p',
        'Paste this prompt into your coding agent with a description of what you want to build. It includes the point you’re looking at.'
      ),
      code,
      action('Copy agent prompt', copyPrompt, 'primary', 'terminal'),
      el(
        'p',
        'Your agent shows you a local preview. Once you approve, it pushes that revision and opens a pull request. World changes can merge automatically after checks pass.'
      )
    )
    if (repo) body.append(actions(link('Repository', repo), link('Open PRs', repo + '/pulls')))
  }
  function layers() {
    begin('layers', 'Layers')
    if (!view.current.layers.length) body.append(el('p', 'No models in this revision.'))
    for (const l of view.current.layers) {
      const b = action(
        '',
        async () => {
          try {
            await view.inspect(l.id)
            inspect(l.id)
          } catch (e) {
            fail(e)
          }
        },
        'name quiet'
      )
      b.append(el('strong', l.title ?? l.id), el('small', l.credits?.join(', ') || l.id + '.' + l.source))
      const toggle = action(
        '',
        () => {
          view.toggle(l.id)
          paint()
        },
        'quiet'
      )
      function paint() {
        const visible = !view.hidden.has(l.id)
        toggle.replaceChildren(icon(visible ? 'visible' : 'hidden'))
        toggle.title = (visible ? 'Hide ' : 'Show ') + (l.title ?? l.id)
        toggle.setAttribute('aria-label', toggle.title)
      }
      paint()
      body.append(row(b, toggle))
    }
    const v = view.current.view
    if (view.current.sky || Object.keys(v).length) {
      body.append(el('hr'), el('h3', 'Environment'))
      if (view.current.sky) body.append(el('p', 'Community panorama'))
      if (v.credits) body.append(el('p', v.credits.join(', ')))
      if (v.license) body.append(el('small', v.license))
      if (v.camera)
        body.append(
          action('Starting view', () => {
            view.home()
            close()
          })
        )
    }
    if (!review) body.append(action('Contribute', contribute, 'primary', 'plus'))
    if (repo) body.append(link('Browse source', repo + '/tree/main/world'))
  }
  function inspect(id: string) {
    selected = id
    const l = selectedLayer(),
      item = view.items.get(id)
    if (!l || !item) return
    begin('detail', l.title ?? l.id)
    if (l.credits?.length) body.append(el('p', l.credits.join(', ')))
    if (l.description) body.append(el('p', l.description))
    if (l.license) body.append(el('small', l.license))
    body.append(
      el('small', l.id + '.' + l.source + ' · ' + l.stats.triangles.toLocaleString() + ' triangles'),
      el('small', 'Position [' + (l.position ?? [0, 0, 0]).join(', ') + '] m')
    )
    if (item.clips.length) {
      const select = el('select')
      select.setAttribute('aria-label', 'Animation')
      select.add(new Option('Still', '-1'))
      item.clips.forEach((clip, i) =>
        select.add(new Option(clip.name || 'Animation ' + (i + 1), String(i)))
      )
      select.value = String(item.playing)
      select.onchange = () => view.play(id, +select.value)
      body.append(select)
    }
    body.append(
      actions(
        action('All layers', layers),
        action(
          'Frame',
          () => {
            close()
            view.frame(id)
          },
          'primary',
          'frame'
        )
      )
    )
    if (!review) body.append(action('Copy agent prompt', copyPrompt, undefined, 'terminal'))
    if (repo) body.append(link('View source', repo + '/blob/main/world/' + l.id + '.' + l.source))
  }
  function visitors() {
    if (!live) return
    begin('people', 'Visitors')
    const list = el('div')
    list.id = 'visitors'
    body.append(
      el('p', 'Jump to another visitor’s viewpoint to explore the world together.'),
      list,
      action('Copy view link', share, undefined, 'link')
    )
    cameras()
  }
  function help() {
    begin('help', 'Controls')
    for (const [desc, key] of [
      ['Orbit', 'Drag'],
      ['Pan', 'Right drag / two fingers'],
      ['Zoom', 'Scroll / pinch'],
      ['Move', 'W A S D'],
      ['Down / up', 'Q / E'],
      ['Faster', 'Shift'],
      ['Aim at a point', 'Double click'],
      ['Frame all', 'F'],
      ['Starting view', 'Home'],
      ['Guides', 'G'],
      ['Layers', 'L'],
      ['Hide or show UI', 'H'],
      ['Close', 'Esc'],
    ])
      body.append(row(el('p', desc), el('kbd', key)))
    body.append(
      el('hr'),
      el(
        'p',
        'Coordinates are in metres with Y up. The dotted ruler is a viewing aid. Double-click a surface to use that point in a prompt.'
      )
    )
    if (!review) body.append(action('How to contribute', contribute))
    body.append(
      action(
        'Third-party notices',
        () => {
          begin('legal', 'Notices')
          const p = el('p', $('notices').textContent ?? '')
          p.style.whiteSpace = 'pre-line'
          body.append(p)
        },
        'subtle'
      )
    )
  }
  function target() {
    begin('target', 'View target')
    let point = view.pose().target
    const v = vectorFields('Target', point, (p) => {
      point = p
    })
    body.append(
      el('p', 'Position the centre of your view. Coordinates are in metres, with Y up.'),
      v,
      actions(
        action('Origin', () => {
          view.aim([0, 0, 0])
          close()
        }),
        action(
          'Go to point',
          () => {
            if ([...v.querySelectorAll('input')].every((i) => i.reportValidity())) {
              view.aim(point)
              close()
            }
          },
          'primary'
        )
      )
    )
  }
  function changes() {
    begin('changes', 'Changes')
    for (const c of world.changes ?? []) {
      const id = c.path.slice(6).split('.')[0]
      const after = world.scene.layers.some((l) => l.id === id)
      const before = world.before?.layers.some((l) => l.id === id)
      if (after || before) {
        const focus = action(
          c.path,
          async () => {
            if (!view.items.has(id)) await switchTo(after ? 'after' : 'before')
            close()
            view.frame(id)
          },
          'name quiet'
        )
        focus.title = 'Frame layer ' + id
        body.append(row(focus, el('em', c.kind)))
      } else body.append(row(el('code', c.path), el('em', c.kind)))
    }
    if (!world.changes?.length) body.append(el('p', 'No changes from the comparison revision.'))
    body.append(
      el(
        'p',
        'Both revisions open offline. Switching preserves your current viewpoint. Reset the view to inspect each revision’s starting camera.'
      )
    )
  }
  async function switchTo(next: string) {
    if (!review || loading || next === mode) return
    loading = true
    document.body.dataset.ready = 'no'
    close()
    mode = next
    $('busy').hidden = false
    for (const side of ['before', 'after']) button(side).setAttribute('aria-pressed', String(side === next))
    try {
      await view.load(next === 'before' ? world.before! : world.scene)
      selected = ''
      loading = false
      $('busy').hidden = true
      refresh()
      document.body.dataset.ready = 'yes'
    } catch (e) {
      fail(e)
    }
  }
  function frame() {
    view.frame()
  }
  function home() {
    view.home()
  }
  function grid() {
    userGuides = !view.grid
    setGuides(userGuides)
  }
  function hideUI() {
    clean = !clean
    document.body.classList.toggle('clean', clean)
    if (clean) notify('Press H or Esc to restore controls.', 1700)
    view.draw()
  }
  const handlers: Record<string, () => void> = {
    home,
    frame,
    grid,
    brief: copyPrompt,
    help,
    close,
    share,
    layers,
    contribute,
    changes,
    people: visitors,
    target,
    before: () => switchTo('before'),
    after: () => switchTo('after'),
    fullscreen: () =>
      void (
        document.fullscreenElement
          ? document.exitFullscreen()
          : document.documentElement.requestFullscreen()
      ).catch(() => notify('Full screen is unavailable here.')),
  }
  document.addEventListener('click', (e) => {
    const btn = (e.target as Element).closest<HTMLButtonElement>('button[data-action]')
    if (!btn || loading) return
    const which = btn.dataset.action!
    if (which === panel) {
      close()
      return
    }
    handlers[which]?.()
  })
  let start: Vec = [0, 0, 0]
  canvas.addEventListener('pointerdown', (e) => {
    start = [e.clientX, e.clientY, performance.now()]
  })
  canvas.addEventListener('click', (e) => {
    if (
      loading ||
      clean ||
      performance.now() - start[2] > 500 ||
      Math.hypot(start[0] - e.clientX, start[1] - e.clientY) > 5
    )
      return
    const hit = view.pick(e.clientX, e.clientY)
    if (hit?.id) inspect(hit.id)
    else {
      selected = ''
      if (panel) close()
    }
  })
  canvas.addEventListener('dblclick', (e) => {
    const hit = view.pick(e.clientX, e.clientY)
    if (hit && !clean) {
      close()
      view.aim(hit.point)
      selected = hit.id ?? ''
    }
  })
  const movement = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE', 'ShiftLeft', 'ShiftRight']
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (clean) hideUI()
      else close()
      return
    }
    if (
      loading ||
      e.metaKey ||
      e.ctrlKey ||
      e.altKey ||
      (e.target as Element)?.closest?.('input,textarea,select')
    )
      return
    if (movement.includes(e.code)) {
      e.preventDefault()
      view.key(e.code, true)
      return
    }
    if (e.repeat) return
    if (e.code === 'KeyH') hideUI()
    if (clean) return
    if (e.key === '?') help()
    if (e.code === 'KeyG') grid()
    if (e.code === 'KeyF') frame()
    if (e.code === 'KeyL') panel === 'layers' ? close() : layers()
    if (e.code === 'Home') home()
  })
  window.addEventListener('keyup', (e) => {
    if (movement.includes(e.code)) view.key(e.code, false)
  })
  window.addEventListener('blur', () => view.keys.clear())
  window.addEventListener('hashchange', () => {
    const pose = poseFromLink()
    if (pose) view.go(pose)
  })
  $('review').hidden = !review
  $('changeCount').textContent = String(world.changes?.length ?? 0)
  document.body.classList.toggle('review', review)
  $('share').hidden = !live && world.host !== 'static'
  $('status').toggleAttribute('disabled', !live)
  $('online').textContent = review
    ? 'PR preview'
    : live
      ? 'Connecting…'
      : world.host === 'static'
        ? 'Shared world'
        : 'Offline'
  button('fullscreen').hidden = !document.fullscreenEnabled
  if (review) {
    $('status').title = 'Offline PR review'
    $('status').setAttribute('aria-label', 'Offline PR review')
  }
  const pose: CameraPose | undefined = poseFromLink()
  await view.load(world.scene, pose)
  if (pose) view.go(pose)
  else if (world.focus && !view.items.has(world.focus) && world.before) {
    await view.load(world.before)
    view.frame(world.focus)
    await view.load(world.scene)
  } else view.home(world.focus)
  loading = false
  $('busy').hidden = true
  refresh()
  document.body.dataset.ready = 'yes'
}
setupIcons()
main().catch(fail)
