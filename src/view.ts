import {
  AmbientLight,
  AnimationMixer,
  Box3,
  Color,
  DirectionalLight,
  EquirectangularReflectionMapping,
  Group,
  LoadingManager,
  MathUtils,
  PerspectiveCamera,
  Plane,
  Raycaster,
  Scene,
  Sphere,
  SRGBColorSpace,
  Texture,
  Vector2,
  Vector3,
  WebGLRenderer,
} from 'three'
import type { AnimationClip, Material, Mesh, Object3D } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { drawGuide } from './guide.ts'
import { applyPlacement } from './placement.ts'
import { round } from './world.ts'
import type { CameraPose, Placement, SceneData, Vec, World } from './world.ts'

type Item = { root: Group; clips: AnimationClip[]; mixer: AnimationMixer; playing: number }
const origin: CameraPose = { eye: [10, 7.2, 14], target: [0, 0, 0] }
const vec = (p: Vector3) => p.toArray().map(round) as Vec
function dispose(root: Object3D) {
  const textures = new Set<Texture>()
  root.traverse((object) => {
    const mesh = object as Mesh
    mesh.geometry?.dispose()
    if (!mesh.material) return
    const materials: Material[] = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
    for (const material of materials) {
      for (const v of Object.values(material)) if (v instanceof Texture) textures.add(v)
      material.dispose()
    }
  })
  for (const t of textures) {
    ;(t.image as ImageBitmap | null)?.close?.()
    t.dispose()
  }
}
async function model(data: ArrayBuffer) {
  const manager = new LoadingManager()
  manager.setURLModifier((url) => {
    if (!url.startsWith('blob:')) throw new Error('Only embedded GLB resources can be loaded')
    return url
  })
  let failed = false
  manager.onError = () => {
    failed = true
  }
  const gltf = await new GLTFLoader(manager).parseAsync(data, '')
  if (failed) {
    dispose(gltf.scene)
    throw new Error('An embedded image could not be loaded')
  }
  const root = new Group()
  root.add(gltf.scene)
  const item: Item = { root, clips: gltf.animations, mixer: new AnimationMixer(gltf.scene), playing: -1 }
  return item
}
const localId = ':draft'
export class WorldView {
  canvas: HTMLCanvasElement
  overlay: HTMLCanvasElement
  renderer: WebGLRenderer
  scene = new Scene()
  camera = new PerspectiveCamera(46, 1, 0.01, 10000)
  controls: OrbitControls
  items = new Map<string, Item>()
  keys = new Set<string>()
  world: World
  current: SceneData
  dirty = true
  moved: () => void = () => {}
  grid = false
  draftId = localId
  #raf = 0
  #previous = 0
  #panorama?: Texture
  #reduce = matchMedia('(prefers-reduced-motion: reduce)').matches
  constructor(canvas: HTMLCanvasElement, overlay: HTMLCanvasElement, world: World) {
    this.canvas = canvas
    this.overlay = overlay
    this.world = world
    this.current = world.scene
    this.renderer = new WebGLRenderer({
      canvas,
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance',
    })
    this.renderer.setClearColor(0x000000, 0)
    this.camera.position.fromArray(origin.eye)
    this.controls = new OrbitControls(this.camera, canvas)
    this.controls.minDistance = 0.005
    this.controls.maxDistance = 1000000
    this.controls.zoomSpeed = 1.25
    this.controls.screenSpacePanning = true
    this.controls.addEventListener('change', () => this.draw())
    this.controls.update()
    const resize = () => {
      const w = canvas.clientWidth,
        h = canvas.clientHeight
      if (!w || !h) return
      const pr = Math.min(devicePixelRatio, 2)
      this.camera.aspect = w / h
      this.renderer.setPixelRatio(pr)
      this.renderer.setSize(w, h, false)
      overlay.width = w * pr
      overlay.height = h * pr
      this.draw()
    }
    new ResizeObserver(resize).observe(canvas)
    resize()
  }
  async bytes(key: string) {
    const b64 = this.world.files?.[key]
    if (b64 !== undefined) {
      const raw = atob(b64)
      const data = new Uint8Array(raw.length)
      for (let i = 0; i < data.length; i++) data[i] = raw.charCodeAt(i)
      return data.buffer
    }
    if (this.world.host !== 'live' || !/^[0-9a-f]{64}$/.test(key)) throw new Error('Missing embedded asset')
    const res = await fetch('/content/' + key)
    if (!res.ok) throw new Error('Content unavailable. Reload to get the latest version.')
    return res.arrayBuffer()
  }
  async load(state: SceneData) {
    const previous = this.current
    this.current = state
    const view = state.view
    if (this.#panorama && previous.sky !== state.sky) {
      ;(this.#panorama.image as ImageBitmap | null)?.close?.()
      this.#panorama.dispose()
      this.#panorama = undefined
    }
    if (state.sky && !this.#panorama) {
      const bytes = await this.bytes(state.sky)
      const map = new Texture(await createImageBitmap(new Blob([bytes]), { imageOrientation: 'flipY' }))
      map.colorSpace = SRGBColorSpace
      map.mapping = EquirectangularReflectionMapping
      map.needsUpdate = true
      this.#panorama = map
    }
    this.scene.clear()
    this.scene.background = this.#panorama ?? (view.background ? new Color(view.background) : null)
    this.scene.environment = this.#panorama ?? null
    this.scene.environmentIntensity = view.skyIntensity ?? 1
    this.scene.backgroundIntensity = view.skyIntensity ?? 1
    if (state.layers.length || this.items.has(localId)) this.lights(view)
    for (const [id, item] of this.items) {
      const prior = previous.layers.find((l) => l.id === id),
        next = state.layers.find((l) => l.id === id)
      if (!next || prior?.file !== next.file) {
        item.mixer.stopAllAction()
        dispose(item.root)
        this.items.delete(id)
      }
    }
    for (const layer of state.layers) {
      let item = this.items.get(layer.id)
      if (!item) {
        try {
          item = await model(await this.bytes(layer.file))
        } catch (error) {
          throw new Error(layer.id + ' · ' + (error as Error).message)
        }
        this.items.set(layer.id, item)
        if (item.clips.length && !this.#reduce) this.play(layer.id, 0)
      }
      item.root.name = layer.id
      item.root.visible = true
      applyPlacement(item.root, layer)
      this.scene.add(item.root)
    }
    this.draw()
  }
  lights(view: SceneData['view']) {
    const ambient = view.ambient ?? (this.#panorama ? 0 : 1.65)
    const key = view.key ?? (this.#panorama ? 0 : 2.1)
    if (ambient) this.scene.add(new AmbientLight(0xffffff, ambient))
    if (key) {
      const light = new DirectionalLight(0xffffff, key)
      light.position.set(4, 7, 5)
      this.scene.add(light)
    }
  }
  async draft(bytes: ArrayBuffer, spec: Placement) {
    const item = await model(bytes)
    this.removeDraft()
    if (!this.current.layers.length) this.lights(this.current.view)
    this.items.set(localId, item)
    applyPlacement(item.root, spec)
    this.scene.add(item.root)
    if (item.clips.length && !this.#reduce) this.play(localId, 0)
    this.frame(localId)
  }
  removeDraft() {
    const old = this.items.get(localId)
    if (!old) return
    old.mixer.stopAllAction()
    old.root.removeFromParent()
    dispose(old.root)
    this.items.delete(localId)
    if (!this.current.layers.length) this.scene.clear()
    this.draw()
  }
  place(spec: Placement) {
    const draft = this.items.get(localId)
    if (draft) {
      applyPlacement(draft.root, spec)
      this.draw()
    }
  }
  toggle(id: string) {
    const item = this.items.get(id)
    if (item) {
      item.root.visible = !item.root.visible
      this.draw()
    }
  }
  play(id: string, index: number) {
    const item = this.items.get(id)
    if (!item) return
    item.mixer.stopAllAction()
    item.playing = index
    if (item.clips[index]) item.mixer.clipAction(item.clips[index]).reset().play()
    this.draw()
  }
  guides(active: boolean) {
    this.grid = active
    this.overlay.hidden = !active
    this.draw()
  }
  pose(): CameraPose {
    return { eye: vec(this.camera.position), target: vec(this.controls.target) }
  }
  go(p: CameraPose) {
    this.camera.position.fromArray(p.eye)
    this.controls.target.fromArray(p.target)
    this.controls.update()
    this.draw()
  }
  aim(at: Vec) {
    const d = new Vector3().fromArray(at).sub(this.controls.target)
    this.camera.position.add(d)
    this.controls.target.add(d)
    this.controls.update()
    this.draw()
  }
  frame(id?: string) {
    if (this.canvas.clientHeight) this.camera.aspect = this.canvas.clientWidth / this.canvas.clientHeight
    const bounds = new Box3()
    for (const [key, item] of this.items) {
      if (id && key !== id) continue
      if (!id && !item.root.visible) continue
      if (id) item.root.visible = true
      bounds.expandByObject(item.root)
    }
    if (bounds.isEmpty()) {
      this.go(origin)
      if (id && this.items.has(id)) this.aim(vec(this.items.get(id)!.root.position))
      return
    }
    const sphere = bounds.getBoundingSphere(new Sphere())
    const fov = MathUtils.degToRad(this.camera.fov / 2)
    const dist = Math.max(
      0.01,
      (sphere.radius * 1.25) / Math.sin(Math.min(fov, Math.atan(Math.tan(fov) * this.camera.aspect)))
    )
    this.controls.target.copy(sphere.center)
    this.camera.position.fromArray(origin.eye).normalize().multiplyScalar(dist).add(sphere.center)
    this.controls.update()
    this.draw()
  }
  home(id?: string) {
    if (!id && this.current.view.camera) this.go(this.current.view.camera)
    else this.frame(id)
  }
  pick(x: number, y: number, includeDraft = true) {
    const r = this.canvas.getBoundingClientRect(),
      ray = new Raycaster()
    ray.setFromCamera(
      new Vector2(((x - r.left) * 2) / r.width - 1, 1 - ((y - r.top) * 2) / r.height),
      this.camera
    )
    const roots = [...this.items.entries()].filter(
      ([id, it]) => it.root.visible && (includeDraft || id !== localId)
    )
    const hit = ray.intersectObjects(
      roots.map(([, it]) => it.root),
      true
    )[0]
    if (hit) {
      let root = hit.object
      while (root.parent && root.parent !== this.scene) root = root.parent
      return { point: vec(hit.point), id: roots.find(([, it]) => it.root === root)?.[0] }
    }
    const point = ray.ray.intersectPlane(new Plane(new Vector3(0, 1, 0)), new Vector3())
    return point ? { point: vec(point), id: undefined } : undefined
  }
  key(code: string, active: boolean) {
    if (active) this.keys.add(code)
    else this.keys.delete(code)
    this.draw()
  }
  #fly(dt: number) {
    const has = (key: string) => +this.keys.has('Key' + key)
    const v = new Vector3(has('D') - has('A'), 0, has('S') - has('W')).applyQuaternion(
      this.camera.quaternion
    )
    v.y += has('E') - has('Q')
    const speed =
      this.controls.getDistance() * (this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') ? 2.2 : 0.42)
    v.normalize().multiplyScalar(speed * dt)
    this.controls.target.add(v)
    this.camera.position.add(v)
    this.controls.update()
  }
  draw() {
    this.dirty = true
    if (!this.#raf) this.#raf = requestAnimationFrame((t) => this.#render(t))
  }
  #render(t: number) {
    this.#raf = 0
    const dt = Math.min(0.05, (t - this.#previous) / 1000)
    this.#previous = t
    const moving = this.keys.size > 0
    if (moving) this.#fly(dt)
    let animating = false
    for (const it of this.items.values())
      if (it.playing >= 0 && it.root.visible) {
        it.mixer.update(dt)
        animating = true
      }
    const d = this.controls.getDistance()
    this.camera.near = Math.max(0.00005, d / 3000)
    this.camera.far = Math.max(5000, d * 4000)
    this.camera.updateProjectionMatrix()
    this.renderer.render(this.scene, this.camera)
    if (this.dirty) {
      if (this.grid) drawGuide(this.overlay, this.camera, this.controls.target)
      this.moved()
      this.dirty = false
    }
    if ((moving || animating) && !this.#raf) this.#raf = requestAnimationFrame((time) => this.#render(time))
  }
}
