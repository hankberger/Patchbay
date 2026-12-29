import { Box3, Group, Matrix4, Quaternion, Vector3 } from 'three'
import { applyPlacement } from '../src/placement.ts'
import type { Gltf } from '../src/glb.ts'
import type { Layer, Placement, Stats } from '../src/world.ts'

// The validator has checked the POSITION extrema against the embedded bytes.
// Never cull by a rest pose if animation, instancing or skinning can move it.
export function spatialInfo(
  json: Gltf,
  stats: Stats,
  placement: Placement
): Pick<Layer, 'bounds' | 'resident'> {
  const root = new Group()
  applyPlacement(root, placement)
  const box = new Box3()
  let resident = !!(stats.lights || stats.clips)
  function visit(index: number, parent: Matrix4) {
    const node = json.nodes![index]
    const local = node.matrix
      ? new Matrix4().fromArray(node.matrix)
      : new Matrix4().compose(
          new Vector3().fromArray(node.translation ?? [0, 0, 0]),
          new Quaternion().fromArray(node.rotation ?? [0, 0, 0, 1]),
          new Vector3().fromArray(node.scale ?? [1, 1, 1])
        )
    const world = local.premultiply(parent)
    if (node.skin !== undefined || node.extensions?.EXT_mesh_gpu_instancing) resident = true
    if (node.mesh !== undefined) {
      for (const p of json.meshes![node.mesh].primitives) {
        const a = json.accessors![p.attributes.POSITION]
        if (!a.min || !a.max || a.normalized || p.targets?.length) {
          resident = true
          continue
        }
        const bound = new Box3(new Vector3().fromArray(a.min), new Vector3().fromArray(a.max))
        box.union(bound.applyMatrix4(world))
      }
    }
    for (const child of node.children ?? []) visit(child, world)
  }
  for (const node of json.scenes![json.scene ?? 0].nodes ?? []) visit(node, root.matrixWorld)
  if (box.isEmpty()) return { resident: true }
  const bounds: Layer['bounds'] = [box.min.toArray(), box.max.toArray()]
  if (!bounds.flat().every(Number.isFinite)) throw new Error('Layer bounds are not finite')
  return { bounds, resident: resident || undefined }
}
