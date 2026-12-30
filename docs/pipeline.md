# A contribution from preview to publication

The contributor makes one publishing decision. Their coding agent prepares the change locally and shows the before and after. After approval the agent pushes that revision and opens a PR. The repository can accept any passing, content-only PR, including edits, removals, shared cameras, lighting and panoramas. This is an open editing policy. Other people's work can change or disappear without a maintainer reading the PR.

```mermaid
flowchart TD
    idea[Contributor describes the change] --> build[Agent works on a local branch]
    build --> preview[Local comparison and web checks]
    preview --> approve{Contributor approves?}
    approve -->|Revise| build
    approve -->|Yes| pr[Agent pushes the previewed commit and opens a PR]
    pr --> gate{Patchbay gate}
    gate -->|Failed check or conflict| build
    gate -->|Only world files| bot[Trusted job requests a merge of this commit]
    gate -->|Code or workflows| human[Code owner reviews the change]
    bot --> current{Still current with main?}
    human --> current
    current -->|No| build
    current -->|Yes| main[Squash into main and verify the build]
    main -->|Tests pass| production[Advance workers-production to the tested commit]
    production --> publish[Cloudflare Workers Builds publishes that revision]
    publish --> check[Compare the live site with the tested build]
```

## What one approval covers

The [agent guide](../AGENTS.md) is the contract for a coding agent. The viewer supplies context through the clipboard. It does not receive credentials or publish changes. Use a personal fork as `origin` and the community repository as `upstream`. The agent needs Git push credentials and either an authenticated GitHub CLI or a local `GH_TOKEN` with PR creation access to the destination. The token covers the API call. Git authenticates the push separately.

In a fresh checkout the agent installs locked dependencies, fetches main, creates a branch and stages just the intended files. Use a single public commit so private drafts or deleted files from earlier commits aren't accidentally pushed. Use a fresh branch if necessary, leaving existing history intact.

```sh
npm ci --ignore-scripts
git fetch upstream main
git switch -c contribution/unique-name upstream/main
npm run world -- list
# Author the requested files and iterate locally.
npm run check
npm run world -- preview --base upstream/main
# Commit just the intended world files, with a public subject and description.
npm run contribute -- prepare
```

The agent can provide the public PR description separately with `--body-file tmp/pr.md`. Otherwise the commit body is used. Include credit, permissions and the impact on other work. Prepare writes the playable comparison, before and after images, web build and report to `dist/contribution/`. It uses committed Git blobs and never contacts GitHub. A checkout without both remotes can preview but cannot submit.

After the contributor approves the shown revision, the agent supplies the printed preview ID. The contributor does not have to type an ID or run Git.

```sh
npm run contribute -- submit --approved <preview-id>
```

Append `--dry-run` to verify the receipt without a push or API request. The ID binds the commit, base, destination, branch, public PR text and preview files. It detects changes, not human intent. An agent must obtain consent in the conversation. GitHub cannot authenticate a chat approval, and other contributors can open ordinary PRs directly.

## What GitHub enforces

[Patchbay gate](../.github/workflows/world.yml) runs on PRs to main, merge groups and published revisions. The check has no path filter. A content-only PR gets the following checks.

1. Compare main with the proposed merge. Reject unexpected paths, executable files, symlinks, mixed engine changes and invalid layer IDs. Tooling and locked dependencies come from the trusted base. The candidate supplies data only.
2. Compile both worlds. Check glTF structure, self-contained resources, images, transforms, duplicate IDs, orphaned placement files and [resource budgets](format.md#browser-budget).
3. Render both revisions in Chromium. Test the actual chunked web package with desktop and mobile viewports. Check content hashes, initial transfers, WebGL and browser errors.
4. Attach a **world-review** artifact with offline comparison, screenshots and `report.json`. The job summary compares opening costs against the limits.
5. After success, a [trusted workflow](../.github/workflows/land.yml) checks the live PR, head commit, fork identity, every changed path including rename sources, and the active main rules. It can request a squash merge for that exact commit only when the complete diff consists of world data. The job runs from main, has read-only access to pull requests and cannot approve a review. It never checks out the fork, loads its artifacts, installs packages or evaluates PR text.
6. GitHub enforces strict checks. If another PR lands first, update the proposed change and run the checks again. After an automatic merge the trusted job sends a [repository dispatch](https://docs.github.com/en/actions/concepts/security/github_token#when-github_token-triggers-workflow-runs) because a push made with the built-in token does not normally start a build. Manual merges trigger a push build. Both paths verify main, package the web build and publish the same tested files.

A PR with no world changes runs the application test suite with read-only access on a disposable GitHub-hosted runner. [CODEOWNERS](../.github/CODEOWNERS) assigns all paths to a maintainer except world data. Code, workflow, dependency and documentation changes require an approving code-owner review. GitHub reads ownership from the base branch. A change cannot remove its own review requirement. Submit content and code separately.

## One-time repository setup

A local clone cannot enforce GitHub settings. Set up the following in the **shared repository only**. No secret belongs in the repository files or a prompt.

1. Use `main` as the default branch. In an independent copy, replace the owner on the first rule of [CODEOWNERS](../.github/CODEOWNERS) with the actual reviewer or team with write access. Verify that GitHub recognizes the owner. Authors cannot approve their own PRs, so a second trusted owner is needed for a maintainer's own code contributions.
2. Enable Actions, squash merging and **Allow auto-merge**. Keep the default workflow token read-only and leave **Allow GitHub Actions to create and approve pull requests** off. Only the trusted merge job requests write access to repository contents. Use GitHub-hosted runners for untrusted PRs. GitHub may still request approval for new forks under the repository's [fork settings](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/approve-runs-from-forks).
3. Once **Patchbay gate** has run, import [main.ruleset.json](../.github/main.ruleset.json) in **Settings → Rulesets** or use the command below. Check for overlapping rules first. There are no bypass actors. Require a PR, fresh code-owner approvals for owned paths, resolved conversations and a strict up-to-date **Patchbay gate** from GitHub Actions. The universal approval count is zero to allow world-only changes. Force pushes and deletion are blocked.
4. Restrict the `cloudflare-production` and `patchbay-merge` GitHub environments to the `main` branch. Follow [Workers setup](#cloudflare-workers-builds) below. The release job skips superseded revisions and fast-forwards the production branch only after the complete build passes.
5. Set the repository variable `PATCHBAY_AUTO_MERGE=true` after verifying the protections. This lets the trusted job request merges automatically. The repository's native auto-merge setting alone does not start a merge. Set the variable to `false` to pause new requests. Handle pending entries separately. The strict setup uses the built-in job token and requires no stored secrets.

```sh
gh api --method POST repos/OWNER/REPO/rulesets --input .github/main.ruleset.json
```

### Cloudflare Workers Builds

1. Create `workers-production` at the first passing main commit. Import [production.ruleset.json](../.github/production.ruleset.json) to require the GitHub Actions check on the promoted commit and block deletion and force pushes. This branch points to a tested commit on `main`. Keep `main` as the default branch for contributions and do not make separate commits on the release branch.
2. In [Workers Builds](https://developers.cloudflare.com/workers/ci-cd/builds/), connect only the shared repository. Set the production branch to `workers-production` and disable preview builds for all other branches. The Worker name must match [wrangler.jsonc](../wrangler.jsonc). Use a build credential with just the access needed for this Worker.
3. Build with `npm ci --ignore-scripts --no-fund --no-audit && PATCHBAY_REPO=hankberger/Patchbay npm run build:worker` (change the slug for another world). Deploy with `npx wrangler deploy`. The build uses the committed dependency lock and Node version. The Worker serves only the generated public directory. Cloudflare holds its own credentials.
4. Set GitHub repository variable `PATCHBAY_URL` to the HTTPS Worker origin. After the first successful deployment set `PATCHBAY_DEPLOY=workers-builds`. Run **Patchbay → Run workflow** on main to verify the public revision. The release job checks the scene fingerprint, Git commit, asset count, and viewer bytes against its tested artifact. If Cloudflare fails after the branch advances, retry that build in Cloudflare before rerunning verification.

### Optional organization merge queue

Eligible [organization repositories](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/configuring-pull-request-merges/managing-a-merge-queue) may use [queue.ruleset.json](../.github/queue.ruleset.json) instead of the strict template. The queue tests the combined scene with earlier queued changes. Use a dedicated GitHub App restricted to the shared repository with Contents write and Pull requests read, without admin, workflow editing or bypass rights. Set the repository variable `PATCHBAY_APP_CLIENT_ID` and the main-only `patchbay-merge` environment secret `PATCHBAY_APP_PRIVATE_KEY`. The job detects [active branch rules](https://docs.github.com/en/rest/repos/rules#get-rules-for-a-branch) and uses the App to request queue entry. It refuses queue mode with the built-in token.

## Conflicts, failures and rollback

- Use distinct file IDs and one optional sidecar per layer. The build generates the web index. No contributor edits a shared list of assets. The same physical location can host multiple works.
- Git stops conflicting edits to the same lines or binary. Preserve both versions until intent is clear. The agent should fetch current main, resolve the change locally, show a revised preview and submit only after approval. A new branch and replacement PR avoid force-pushing over other work.
- Two changes may merge cleanly in Git and still create a duplicate ID or exceed a browser budget together. Strict checks force the later PR to pass on the new base. An organization queue reruns the gate with the earlier queued PRs present. Fix the failing change, then retest.
- The gate does not judge art, spatial overlap, licenses, creator consent, or whether a deletion is desirable. Use public discussion, report abuse and keep backups of the repository. To recover a world change, restore its prior files on a new branch and send a normal content PR. For urgent incidents, pause automatic merges and redeploy the last known good revision using the host's recovery procedure.
- A failed web or Worker test blocks promotion. The workflow stores the offline build for 14 days and the tested Worker assets for seven. Keep previous hash-addressed assets available long enough for already-open sessions to finish fetching them when running your own host.

## Rehearse locally

```sh
npm run verify
npm run test:browser
npm run test:handoff
npm run test:web
npm run test:worker -- --from-web
npx wrangler deploy --dry-run
```

The tests use generated data in disposable workspaces. They cover an individually valid pair of PRs that fails when combined, a stale approval, renamed paths, queue and strict policies, lazy loading, offline comparisons, Worker asset delivery, camera sharing and submission without network access. Verify the repository protections and Cloudflare connection with a test PR before inviting contributors.
