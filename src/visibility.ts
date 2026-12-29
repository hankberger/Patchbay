import { Box3, Frustum, Matrix4, PerspectiveCamera, Vector3 } from 'three'
import { openingLimit } from './world.ts'
import type { CameraPose, Layer, SceneData } from './world.ts'

export const fieldOfView = 46
export function layerBox(layer: Layer) {
  return layer.bounds
    ? new Box3(new Vector3().fromArray(layer.bounds[0]), new Vector3().fromArray(layer.bounds[1]))
    : new Box3()
}

// Shared by the build and viewer. A layer is a unit of transfer, never a plot.
export function visibleLayers(layers: Layer[], camera: PerspectiveCamera) {
  camera.updateMatrixWorld()
  const projection = new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
  const frustum = new Frustum().setFromProjectionMatrix(projection)
  return layers.filter((l) => l.resident || !l.bounds || frustum.intersectsBox(layerBox(l)))
}
export function cameraAt(pose: CameraPose, aspect: number) {
  const camera = new PerspectiveCamera(fieldOfView, aspect)
  camera.position.fromArray(pose.eye)
  const target = new Vector3().fromArray(pose.target)
  camera.lookAt(target)
  updateClipping(camera, camera.position.distanceTo(target))
  return camera
}
export function updateClipping(camera: PerspectiveCamera, distance: number) {
  camera.near = Math.max(0.00005, distance / 3000)
  camera.far = Math.max(5000, distance * 4000)
  camera.updateProjectionMatrix()
}

export function measureView(layers: Layer[], skyBytes: number, skyPixels: number) {
  const usage = {
    bytes: skyBytes,
    requests: skyBytes ? 1 : 0,
    draws: 0,
    vertices: 0,
    triangles: 0,
    pixels: skyPixels,
    lights: 0,
  }
  const keys = new Set<string>()
  for (const layer of layers) {
    if (!keys.has(layer.file)) {
      keys.add(layer.file)
      usage.bytes += layer.bytes
      usage.requests++
    }
    for (const k of ['draws', 'vertices', 'triangles', 'pixels', 'lights'] as const)
      usage[k] += layer.stats[k]
  }
  return usage
}

export function openingBudget(scene: SceneData, skyBytes: number, skyPixels: number) {
  // Without an authored camera Home frames the entire world. Otherwise test
  // a wide view (also contains narrower views at the same vertical FOV).
  const layers = scene.view.camera
    ? visibleLayers(scene.layers, cameraAt(scene.view.camera, 21 / 9))
    : scene.layers
  const usage = measureView(layers, skyBytes, skyPixels)
  for (const k of Object.keys(openingLimit) as (keyof typeof openingLimit)[]) {
    if (usage[k] > openingLimit[k]) {
      throw new Error(
        'Opening view exceeds ' +
          k +
          ' (' +
          usage[k] +
          ' > ' +
          openingLimit[k] +
          '). Optimize visible assets or narrow the shared starting view in world/view.json.'
      )
    }
  }
  return usage
}
