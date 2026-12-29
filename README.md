# Patchbay

A shared 3D world that starts empty. Its contributors make all the content, including any landscape, sky and landmarks. Each Git revision is a visitable scene. Contributors decide how it grows through pull requests and reviews.

## Open the world

Use Node.js 24.12 or newer and a WebGL 2 browser. On Windows, double-click [Play.cmd](Play.cmd). From a terminal, run the following in the project folder.

```sh
npm ci --ignore-scripts
npm start
```

Visit [127.0.0.1:4173](http://127.0.0.1:4173/). The untouched repository opens with **0 layers**. Toggle the measuring guide with **G**. It lives in the viewer UI. There is no physical floor or boundary.

## Make the first contribution

- **With a coding agent**, copy the prompt from the viewer and paste it into your fork alongside your idea. The agent can write a text USD layer, use a local generator, or work with your existing assets. See [AGENTS.md](AGENTS.md).
- **With a model**, drop a self-contained GLB into the viewer. Position and inspect it locally, then download the files for a PR. The preview stays on your device.
- **With an idea**, use **How to contribute** to open a proposal on the configured GitHub repository. Invite others to collaborate. The form includes the point you were looking at.

The [contributor guide](CONTRIBUTING.md) and [file format](docs/format.md) cover the full workflow. World files live in `world/`. They can span any number of layers within the browser budget. A change may add, move, revise or remove work. The community reviews the effect on the whole scene.

## Explore

| Action | Control |
| --- | --- |
| Orbit, pan, zoom | Drag, right drag, wheel or pinch |
| Move freely | WASD, Q down, E up, Shift for speed |
| Target a point | Double-click a surface or enter coordinates at lower left |
| Inspect and isolate work | Click a model or open Layers with L |
| Frame visible layers, reset to opening view | F, Home |
| Toggle guides, hide controls, get help | G, H, ? |
| Meet someone | Click the online count, then **Join view** |
| Share a viewpoint | Click the link icon |

## What persists

Git stores all shared content and its history. Merge a change and redeploy main to update the public world. The Node host shares anonymous camera positions through WebSockets while visitors are connected. No account or database is required. Local drafts disappear on reload unless saved.

The browser uses Three.js and WebGL 2. Community GLB files retain their embedded resources. The build converts supported self-contained USDA text to GLB. The optional static USD export includes geometry and base or vertex colors. See [format limits](docs/format.md).

## Commands

| Command | Result |
| --- | --- |
| `npm run dev` | Local live reload for valid world and client changes |
| `npm run world -- list` | List layers, placement and scene cost |
| `npm run world -- brief` | Print an agent prompt |
| `npm run world -- add ../work.glb` | Validate and import a local GLB or USDA file |
| `npm run check` | Validate world files and browser budget |
| `npm run world -- preview` | Compare working files with main in `dist/preview/index.html` |
| `npm run world -- photo` | Save a screenshot to `dist/world.png` |
| `npm run review -- main HEAD --photos` | Review a committed change in `dist/review/` |
| `npm run build` | Produce a self-contained offline viewer at `dist/index.html` |
| `npm run export:usd` | Write `dist/usd/Patchbay.usda` and referenced mesh layers |
| `npm run verify` | Run type checking, validation, tests and offline build |
| `npm run test:browser` | Verify the two-visitor, private preview, review and mobile workflows |

For screenshots and browser tests, use installed Chrome, Edge or `npx playwright install chromium`. Automated tests create temporary geometry in isolated workspaces. They never add content to the shared world.

## Start a community

Choose licensing and attribution terms with your contributors. Publish main to your own GitHub repository, enable Actions, and configure `PATCHBAY_REPO=owner/repository` on the host. Set up review access for the people who will maintain the world. The [workflow](.github/workflows/world.yml) builds a **world-review** artifact for content PRs with an offline viewer, screenshots and a change report.

See [hosting and review](docs/hosting.md) for Docker, deployment, trust boundaries and the source ZIP. [Third-party notices](docs/notices.md) ship inside offline pages.
