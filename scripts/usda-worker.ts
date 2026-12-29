import { parentPort, workerData } from 'node:worker_threads'
import { LoadingManager } from 'three'
import { USDLoader } from 'three/addons/loaders/USDLoader.js'
import { encodeGLB } from './author.ts'

// Only a self-contained layer is interpreted. References to other layers, paths, and
// procedural composition are deliberately outside this lightweight browser adapter.
const raw: string = workerData
if (!/^#usda 1\.0(?:\s|$)/.test(raw)) throw new Error('Expected a #usda 1.0 text layer')
if (
  /@|\b(?:references|payload|subLayers|inherits|specializes|clips|asset)\b|__proto__|constructor|prototype/.test(
    raw
  )
)
  throw new Error(
    'Flatten USDA into a self-contained layer without asset references, or export an embedded GLB'
  )
if ((raw.match(/\b(?:def|over|class)\s/g) ?? []).length > 3000)
  throw new Error('Too many USD prim declarations')
const manager = new LoadingManager()
manager.setURLModifier(() => {
  throw new Error('External resources are disabled')
})
const group = new USDLoader(manager).parse(raw)
group.traverse((obj) => {
  obj.userData = {}
})
const bytes = await encodeGLB(group)
parentPort!.postMessage(bytes)
