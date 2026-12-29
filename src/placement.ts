import { MathUtils } from 'three'
import type { Object3D } from 'three'
import type { Placement } from './world.ts'

export function applyPlacement(root: Object3D, spec: Placement) {
  root.position.fromArray(spec.position ?? [0, 0, 0])
  const [x, y, z] = spec.rotation ?? [0, 0, 0]
  root.rotation.set(MathUtils.degToRad(x), MathUtils.degToRad(y), MathUtils.degToRad(z), 'XYZ')
  root.scale.setScalar(spec.scale ?? 1)
  root.updateMatrixWorld(true)
}
