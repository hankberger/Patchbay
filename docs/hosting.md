# Hosting and review

## Publish a clean starting point

The source ZIP includes `dist/Patchbay.bundle`, which contains the empty community repository. To restore Git history, open a terminal in the extracted Patchbay folder and clone the bundle into a separate directory.

```sh
git clone -b main dist/Patchbay.bundle ../Patchbay-community
cd ../Patchbay-community
git remote remove origin
npm ci --ignore-scripts
npm start
```

The last command starts the live server. If you already have a Git checkout, skip the bundle and use that checkout. You can also use the extracted ZIP directly for local work. The standalone `dist/index.html` needs no Node installation.

To contribute to [Patchbay](https://github.com/hankberger/Patchbay), use the [agent guide](../AGENTS.md). For an independent community, agree on rights for code and contributed art, credit and how people can raise concerns. This starter does not grant a license for new contributions. Create a repository with main as the default branch, connect it as origin, then push main. Follow [the pipeline setup](pipeline.md#one-time-repository-setup) to protect main and authorize automated content merges.

## Cloudflare Workers

The production entry point is [worker/index.ts](../worker/index.ts). Wrangler serves the viewer and its content hashes from `dist/worker/`. A Durable Object per scene revision shares up to 40 visitors' camera poses. Only the connection carries each visitor's pose. There are no writes to the world from a browser. The Worker checks the WebSocket origin, message size and rate. `/healthz` returns the scene fingerprint, Git revision, asset count and connected visitor count.

Use Node 24.12 or newer and install the locked development dependencies. Set `PATCHBAY_REPO=owner/repository` before building outside GitHub Actions so agent prompts link to the right project.

```sh
npm ci --ignore-scripts
npm run test:worker
npx wrangler deploy --dry-run
npm run dev:worker
```

The last command starts the local Worker on loopback. In an independent deployment, choose a unique Worker name in [wrangler.jsonc](../wrangler.jsonc), adjust the public link and follow [the pipeline setup](pipeline.md#one-time-repository-setup). Keep the first SQLite class migration for new installations. Only the generated public directory is served. Never expose all of `dist/`, which can also contain private previews.

## Self-host with Node

Run one Node instance with `npm ci --omit=dev --ignore-scripts` and `npm start`. Set `PATCHBAY_REPO` before starting for project links and agent prompts. Serve from the origin root with HTTPS and WebSocket upgrades for `/live`. Preserve the HTTP Host header. Give the proxy a socket timeout above 20 seconds. Keep development watch mode local. Apply traffic limits appropriate to your host.

| Setting | Default | Purpose |
| --- | --- | --- |
| `HOST` | `127.0.0.1` | Service bind address |
| `PORT` | `4173` | HTTP and WebSocket port |
| `PATCHBAY_REPO` | unset | GitHub `owner/repository` for project links and prompts |
| `PATCHBAY_CHROME` | automatic | Optional browser binary for photos and tests |

The host reads `world/` at startup, serves validated resources by content digest and publishes the revision fingerprint at `/healthz`. It accepts no world edits by HTTP or WebSocket. The Node process shares anonymous camera positions for up to 40 connected tabs and forgets them on disconnect. No uploaded files, account database, cookies or mounted data volumes are needed.

After the main checks pass, update or replace the Node server from that exact revision. The scene persists in Git. Back up that repository. Restore a previous scene by redeploying a known revision, then submit a revert PR. The included deployment workflow targets Cloudflare Workers. Manage any separate Node service independently.

### Static web hosting

Use `npm run test:web` to build and verify `dist/web/`. Publish only this directory over HTTP or HTTPS. Keep the `content/` directory beside `index.html`. A subpath such as `/Patchbay/` works. Configure HTML for revalidation and cache immutable content hashes when the host permits it. This standalone version has no live presence.

### Docker Compose

```sh
docker compose up -d --build
docker compose ps
```

The port is published on loopback. Set `PATCHBAY_PORT` to change the host port if a local Node copy is already running. Use `docker compose up -d --build` after updating main. Stop with `docker compose down`.

### Offline distribution

Run `npm run build` and open `dist/index.html` directly. The offline viewer embeds every model and supports copying agent prompts without a live server. It has no shared visitors. It includes the repository link configured at build time. Rebuild on each accepted change.

## Review together

A content PR may touch multiple files under `world/`. The [workflow](../.github/workflows/world.yml) compares the base and proposed merge commits, prepares the base in a separate worktree and installs its locked dependencies without lifecycle scripts. The review tool reads submitted Git blobs as data. It validates both worlds, rejects executable files, symlinks and mixed application changes, then renders the comparison offline. It does not import generator code from the PR.

Download **world-review** from the Actions run. It contains `index.html`, `before.png`, `after.png` and `report.json`. The comparison keeps one camera as you switch revisions. Click a changed model in the file list to frame it. Choose Home to inspect each revision's own starting view. Check creators, permissions, environment changes, performance and removed work with the people affected. Use the PR discussion for concerns, feedback and proposed revisions.

For local review of committed changes, run `npm run review -- main HEAD --photos --web` on a trusted copy with the candidate available as a Git revision. The base must be an ancestor. Use a current merge revision or merge the latest base into your branch first.

PRs that change only documentation, code or workflows run application tests on disposable runners and need human review. Keep deployment credentials out of PR jobs. Treat previews from unfamiliar workflows as untrusted files. Under the automatic content policy, a world change can merge before anyone comments on it. A push to main verifies the project and builds both the offline and web packages.
