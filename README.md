# Patchbay

[Open Patchbay](https://patchbay.hanksberger.workers.dev/) · [Contribute with an agent](AGENTS.md) · [Builds and previews](https://github.com/hankberger/Patchbay/actions/workflows/world.yml)

A shared 3D world that starts empty. Its contributors make all the content, including any landscape, sky and landmarks. Each Git revision is a visitable scene. Contributors decide how it grows through pull requests and reviews.

## Run locally

Use Node.js 24.12 or newer and a WebGL 2 browser. On Windows, double-click [Play.cmd](Play.cmd). From a terminal, run the following in the project folder.

```sh
npm ci --ignore-scripts
npm start
```

Visit [127.0.0.1:4173](http://127.0.0.1:4173/). The untouched repository opens with **0 layers**. Toggle the measuring guide with **G**. It lives in the viewer UI. There is no physical floor or boundary.

## Make the first contribution

Choose **Copy agent prompt** in the viewer. Paste it into your coding agent alongside your idea. The prompt carries the current coordinates and selected layer, if any. You can also get the prompt from the terminal with `npm run world -- brief`.

Your agent follows [AGENTS.md](AGENTS.md) to write or generate the scene, place it, check the result and show you a before-and-after preview. Approve that version once. The agent pushes the reviewed commit to your fork, opens a PR and reports the result.

The [contributor guide](CONTRIBUTING.md) and [file format](docs/format.md) cover the full workflow. World files live in `world/`. A change may add, move, revise or remove work. The [protected merge workflow](docs/pipeline.md) accepts world-only PRs automatically once they pass against current `main`. Code and workflow changes need human review.

## Explore

| Action | Control |
| --- | --- |
| Orbit, pan, zoom | Drag, right drag, wheel or pinch |
| Move freely | WASD, Q down, E up, Shift for speed |
| Target a point | Double-click a surface or enter coordinates at lower left |
| Inspect and isolate work | Click a model or open Layers with L |
| Frame visible layers, reset to opening view | F, Home |
| Toggle guides, hide controls, get help | G, H, ? |
| Meet someone on the live site | Click the online count, then **Join view** |
| Share a viewpoint | Click the link icon |

## What persists

Git stores all shared content and history. A Cloudflare Worker serves the tested viewer and its assets. A Durable Object shares anonymous camera positions over WebSockets while visitors are connected. The local Node server supports the same live protocol. No viewer account is required.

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
| `npm run contribute -- prepare` | Render a committed change, check its web build and prepare the exact PR for approval |
| `npm run contribute -- submit --approved <preview-id>` | Push the approved commit and open the PR. Add `--dry-run` for a network-free rehearsal |
| `npm run world -- photo` | Save a screenshot to `dist/world.png` |
| `npm run review -- main HEAD --photos` | Review a committed change in `dist/review/` |
| `npm run build` | Produce a self-contained offline viewer at `dist/index.html` |
| `npm run build:web` | Package the web viewer and hash-addressed assets in `dist/web/` |
| `npm run dev:worker` | Build the live site and run it locally in Wrangler |
| `npm run test:worker` | Test the Worker with Chromium and multiple WebSocket clients |
| `npm run build:worker` | Generate the live site in `dist/worker/` for `wrangler.jsonc` |
| `npm run test:web` | Build and test the actual web package in desktop and mobile Chromium viewports |
| `npm run test:handoff` | Exercise preparation, approval and dry-run submission in a temporary repository |
| `npm run export:usd` | Write `dist/usd/Patchbay.usda` and referenced mesh layers |
| `npm run verify` | Run type checking, validation, tests and offline build |
| `npm run test:browser` | Verify agent prompts, shared camera views, mobile controls and PR review |

For screenshots and browser tests, use installed Chrome, Edge or `npx playwright install chromium`. Automated tests create temporary geometry in isolated workspaces. They never add content to the shared world.

## Start a community

Choose licensing and attribution terms with your contributors. For an independent world, publish main to your own GitHub repository, enable Actions, and configure `PATCHBAY_REPO=owner/repository` on your host. Follow [the one-time setup](docs/pipeline.md#one-time-repository-setup) for protected merges and Worker deployment. Without a remote the preview works locally.

See [hosting and review](docs/hosting.md) for Docker, deployment, trust boundaries and the source ZIP. [Third-party notices](docs/notices.md) ship inside offline pages.
