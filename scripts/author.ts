import { writeFileSync } from 'node:fs'
import type { AnimationClip, Object3D } from 'three'
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js'

// GLTFExporter uses FileReader only to turn its own Blobs into buffers for binary output.
class BinaryReader {
  result?: ArrayBuffer
  onloadend?: () => void
  async readAsArrayBuffer(blob: Blob) {
    this.result = await blob.arrayBuffer()
    this.onloadend?.()
  }
}

export async function encodeGLB(scene: Object3D, animations: AnimationClip[] = scene.animations) {
  if (typeof FileReader === 'undefined') Object.assign(globalThis, { FileReader: BinaryReader })
  scene.updateMatrixWorld(true)
  const result = await new GLTFExporter().parseAsync(scene, { binary: true, animations })
  if (!(result instanceof ArrayBuffer)) throw new Error('Unable to encode GLB')
  return Buffer.from(result)
}

/** For a contributor's own local generator. No contributor scripts run on the server or in review. */
export async function writeGLB(file: string, scene: Object3D, animations?: AnimationClip[]) {
  if (!file.endsWith('.glb')) throw new Error('Choose a .glb destination')
  writeFileSync(file, await encodeGLB(scene, animations))
}
