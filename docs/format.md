# World files

The only inputs to the world are files under `world/`. The directory is deliberately empty apart from a zero-byte Git placeholder. The viewer's ruler, controls and neutral inspection lighting stay outside authored content.

| File | Purpose |
| --- | --- |
| `<id>.glb` | A self-contained binary glTF 2.0 scene |
| `<id>.usda` | A self-contained ASCII USD layer, converted at build time |
| `<id>.json` | Optional metadata and placement for the matching scene |
| `view.json` | Optional shared camera, background and light settings |
| `sky.jpg` or `sky.png` | Optional 2:1 equirectangular panorama, used for background and reflections |

Use one model format per ID. File IDs may contain 1–80 lowercase letters, digits, hyphens or underscores. Begin with a letter or digit. Reserve `view`, `sky` and Windows device names. Titles and credits can be Unicode. Keep files directly in the directory. A PR can include multiple layers, transformations, environment edits, renames and removals.

## Coordinates

One world unit is one metre. The world is right-handed with Y up. The ruler shows the XZ plane at Y = 0. The space above and below is available. Layers can intersect, share an origin or include many objects. Choose the internal origin and scale in your own authoring tool.

The viewer preserves the embedded transforms, then applies any sidecar's uniform scale, rotation in degrees using Three.js XYZ Euler order and translation. Missing values mean identity. For instance, an optional sidecar can contain the following fields.

```json
{
  "title": "Public title",
  "credits": ["First contributor", "Second contributor"],
  "position": [14, -3, 8.5],
  "rotation": [0, 35, 0],
  "scale": 1
}
```

It can also contain a plain-text `description` and `license`. See the [metadata schema](layer.schema.json). A change to placement can be made without touching the GLB. Double-click a surface in the viewer to include its coordinates in the next agent prompt.

## Authoring options

### Binary glTF

Use embedded buffers and images, including textures. PNG, JPEG and still WebP are supported. Standard materials, vertex colors, skins, morph targets, punctual lights and animations can travel with the work. The initial scene is the GLB's default scene. The first animation loops unless reduced motion is requested. Choose a different clip or still pose in the layer inspector. Embedded cameras do not change the shared opening view.

Use uncompressed geometry. Flatten external dependencies and avoid extension-specific decoders such as Draco, meshopt and KTX2. CI runs the Khronos glTF validator and opens the compiled result in Chromium. Check the actual result for material and extension compatibility.

### ASCII USD

Use a single UTF-8 layer with a `#usda 1.0` header. Explicitly author `metersPerUnit` and `upAxis`. The build calls the bundled Three.js USD loader in a worker, then serializes its scene to GLB. The original text stays in Git. This path works best for ordinary transforms, meshes, supported geometric primitives, vertex colors and simple materials. Authoring tools can flatten more complex USD stages before contribution.

References, sublayers, payloads, external files and procedural composition are outside this importer. Use an embedded GLB for textured models or features that do not survive conversion. Some USD features can be ignored by the adapter. Check the result visually. Binary USD and USDZ are not world input formats.

### Local code

An agent can create a local script in `tmp/` using the installed Three.js. Use your own geometry and materials. Pass the completed object to the included helper from a local script.

```js
import { writeGLB } from '../scripts/author.ts'

// scene is the Object3D you authored.
await writeGLB('world/my-layer.glb', scene, scene.animations)
```

Run the generator from the repository root. The helper targets geometry, material factors, vertex colors and motion. Use a DCC exporter or your preferred glTF tooling for image textures. Generated scenes are standard binary data. No contributor script needs to be trusted or executed at runtime.

## Community environment

All keys in [view.json](view.schema.json) are optional. A PR can change just the starting camera or lighting. Omit the file entirely to frame the available layers automatically.

| Setting | Meaning |
| --- | --- |
| `camera` | An object with different `eye` and `target` triples in world coordinates |
| `background` | Six-digit hex color with leading #, used when no panorama exists |
| `ambient`, `key` | White fill and directional intensity from 0 to 100. Set both to zero for fully authored lighting |
| `skyIntensity` | Panorama lighting and background intensity, default 1 |
| `credits`, `license` | Attribution for the environment |

The default viewer uses neutral illumination for inspection, with ambient 1.65 and key 2.1. Both default to zero with a panorama. You can include light sources in your GLB. The viewer never creates a floor, sky asset, avatar, backdrop model or example prop.

## Browser budget

Each layer becomes one independently loadable GLB. A file may contain multiple objects. Choose boundaries that make sense for editing and viewing. Separate distant geometry and keep objects commonly seen together in the same layer. Avoid cutting a binary file into arbitrary byte ranges.

The compiler generates world-space bounding boxes, accounting for nested transforms and placement. The web viewer loads static layers that intersect the camera frustum, releases them when they leave it and requests them again as needed. Four layers can load concurrently. Repeated placements share a download within a loading batch. The Node server serves content hashes with immutable cache headers. Lights, animation, skinning, morph targets, instancing and uncertain bounds stay resident. Offline and PR comparison pages embed all content.

| Resource | Limit |
| --- | --- |
| Individual GLB or converted GLB | 4 MiB |
| USDA text | 4 MiB |
| Placement or view JSON | 16 KiB |
| Panorama | 4 MiB |
| Layers | 256 |
| Source and compiled world | 96 MiB each |
| Full scene | 2 million triangles, 4 million vertices, 2,500 primitive draws, 32 lights |
| Image dimensions | 8,192 pixels per edge, 16,777,216 pixels per image, 67,108,864 pixels total |

### Opening view

The starting budget is **12 MiB in at most 32 distinct asset requests**, including the panorama, plus at most 500,000 triangles, 1 million vertices, 600 primitive draws, 12 lights and 16,777,216 decoded image pixels. The viewer HTML and JavaScript are separate from the asset budget. This is a starting policy for Patchbay. Test on real devices as the world grows.

With no shared camera, Home frames all layers, so every layer counts. An authored camera is tested at a 21∶9 aspect ratio with a fixed vertical field of view. The web smoke check also measures the real desktop and phone requests. Reusing a file saves transfer bytes, but each visible placement still counts toward drawing and decoding costs. The reported draw count is a primitive estimate. Browser and material passes can add work.

Run `npm run check` to validate the scene. File splitting alone cannot fix a crowded view. Simplify geometry, resize textures, combine compatible materials, or use a deliberate opening camera. There is no reserved land. Panning or framing all layers can expose more than the opening budget, up to the full scene limits. The current viewer has no automatic lower-detail meshes or hard frame-rate guarantee.

### Export

Static USD export writes each converted layer's triangle mesh positions and base or vertex colors. It omits textures, animation, camera, lights and panorama. Keep `dist/usd/layers/` next to `Patchbay.usda`.
