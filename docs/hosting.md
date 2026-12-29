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

Before going public, agree on rights for the code and contributed art, credit, who can review and merge, and how people can raise concerns. This starter does not grant a license for new contributions. Create a repository on GitHub with main as the default branch, connect that repository as origin, then push main. Enable Issues for proposals and Actions for PR previews. Protect main and give trusted community members review access. No repository is created automatically.

## Host the shared world

Run one Node instance with `npm ci --omit=dev --ignore-scripts` and `npm start`. Set `PATCHBAY_REPO` before starting for project links, GitHub issues and agent prompts. Serve from the origin root with HTTPS and WebSocket upgrades for `/live`. Preserve the HTTP Host header. Give the proxy a socket timeout above 20 seconds. Keep development watch mode local. Apply traffic limits appropriate to your host.

| Setting | Default | Purpose |
| --- | --- | --- |
| `HOST` | `127.0.0.1` | Service bind address |
| `PORT` | `4173` | HTTP and WebSocket port |
| `PATCHBAY_REPO` | unset | GitHub `owner/repository` for project links and prompts |
| `PATCHBAY_CHROME` | automatic | Optional browser binary for photos and tests |

The host reads `world/` at startup, serves validated resources by content digest and publishes the revision fingerprint at `/healthz`. It accepts no world edits by HTTP or WebSocket. The Node process shares anonymous camera positions for up to 40 connected tabs and forgets them on disconnect. No uploaded files, account database, cookies or mounted data volumes are needed.

After merging a PR, update or replace the server from the new main. The scene persists in Git. Back up that repository. A host can restore a previous scene by redeploying a known revision. Update the latest branch through an ordinary reviewed revert. The included workflow does not deploy.

### Docker Compose

```sh
docker compose up -d --build
docker compose ps
```

The port is published on loopback. Set `PATCHBAY_PORT` to change the host port if a local Node copy is already running. Use `docker compose up -d --build` after updating main. Stop with `docker compose down`.

### Offline distribution

Run `npm run build` and publish `dist/index.html` on a static host or open the file directly. The offline viewer embeds the available models, permits private GLB previews and has no shared visitors. It includes the repository link configured at build time. Rebuild on each accepted change.

## Review together

A content PR may touch multiple files under `world/`. The [workflow](../.github/workflows/world.yml) compares the base and proposed merge commits, prepares the base in a separate worktree and installs its locked dependencies without lifecycle scripts. The review tool reads submitted Git blobs as data. It validates both worlds, rejects executable files, symlinks and mixed application changes, then renders the comparison offline. It does not import generator code from the PR.

Download **world-review** from the Actions run. It contains `index.html`, `before.png`, `after.png` and `report.json`. The comparison keeps one camera as you switch revisions. Click a changed model in the file list to frame it. Choose Home to inspect each revision's own starting view. Check creators, permissions, environment changes, performance and removed work with the people affected. The PR conversation is where the community decides what to merge.

For local review of committed changes, run `npm run review -- main HEAD --photos` on a trusted copy with the candidate available as a Git revision. The base must be an ancestor. Use a current merge revision or merge the latest base into your branch first.

PRs that change only documentation, code or workflows skip content rendering. Review such changes manually before running them. Keep workflow changes under trusted review, use isolated runners for forks and keep deployment credentials out of PR jobs. Treat previews from unfamiliar workflows as untrusted files. A push to main runs the project checks and builds the offline page. The scene validator enforces finite resource limits, and human review still matters for untrusted data, usability, attribution and artistic direction.
