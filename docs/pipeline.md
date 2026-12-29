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
    gate -->|Only world files| app[GitHub App approves the tested commit]
    gate -->|Code or workflows| human[Maintainer review]
    app --> queue[Merge queue tests the combined scene]
    human --> queue
    queue -->|Failure| build
    queue -->|Pass| main[Merge to main and verify the build]
    main -->|Tests pass and Pages enabled| publish[Publish the tested web directory]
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

[Patchbay gate](../.github/workflows/world.yml) is a single required job. It runs on PRs to main, on `merge_group` and after pushes to main. The check has no path filter. A content-only PR gets the following checks.

1. Compare main with the proposed merge. Reject unexpected paths, executable files, symlinks, mixed engine changes and invalid layer IDs. Tooling and locked dependencies come from the trusted base. The candidate supplies data only.
2. Compile both worlds. Check glTF structure, self-contained resources, images, transforms, duplicate IDs, orphaned placement files and [resource budgets](format.md#browser-budget).
3. Render both revisions in Chromium. Test the actual chunked web package with desktop and mobile viewports. Check content hashes, initial transfers, WebGL and browser errors.
4. Attach a **world-review** artifact with offline comparison, screenshots and `report.json`. The job summary compares opening costs against the limits.
5. After success, a separate [trusted workflow](../.github/workflows/land.yml) checks the live PR, head commit, fork identity, every changed path including rename sources, and the active main rules. Only a complete content-only diff can get the App's approval. Both approval and merge requests name the tested SHA. The privileged job never checks out the fork, loads its artifacts, installs packages or evaluates PR text.

A PR with no world changes runs the application test suite with read-only access on a disposable GitHub-hosted runner. Code, workflow, dependency and documentation changes need human approval. The App never approves these. Submit content and code separately.

## One-time repository setup

A local clone cannot enforce GitHub settings. Set up the following in the **shared repository only**. No secret belongs in the repository files or a prompt.

1. Use `main` as the default branch. Enable Actions and squash merging. Run the workflow once so GitHub recognizes **Patchbay gate**. Retain read-only default workflow permissions. Use GitHub-hosted runners for untrusted PRs. GitHub may still request approval for runs from new forks under the repository's [fork settings](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/approve-runs-from-forks).
2. Import [main.ruleset.json](../.github/main.ruleset.json) in **Settings → Rules → Rulesets**, or use the command below once with an administrator account. Check for existing, overlapping rules first. The template has no bypass actors. It blocks force pushes and deletion, requires a PR, one fresh approval, resolved conversations, the check from GitHub Actions and a merge queue. The App supplies the one approval for world data. Leave code approval to maintainers.
3. Install a dedicated GitHub App on just this repository. Give it **Contents** and **Pull requests** read and write access, plus the default metadata access. Do not grant administration, workflow editing or bypass rights. Store its client ID as the repository variable `PATCHBAY_APP_CLIENT_ID`. Create the `patchbay-merge` environment, restrict deployment branches to the protected `main` branch, and put `PATCHBAY_APP_PRIVATE_KEY` in that environment's secrets. The trusted job mints a short-lived token so an App merge triggers the next build.
4. Set the repository variable `PATCHBAY_AUTO_MERGE` to `true` after testing protection on a disposable repository. The App checks the active rules, then requests a protected merge. It has no admin override. Disable the variable to pause new automatic approvals and queue requests. Remove pending entries separately if needed.
5. For static hosting, choose **Settings → Pages → Source → GitHub Actions**, restrict the `github-pages` environment to main, and set `PATCHBAY_PAGES=true` as a repository variable. A successful main build uploads the exact tested `dist/web/` tree. The deployment skips superseded commits. Pages has no shared camera service. The [Node host](hosting.md) supports presence and needs its own release integration.

```sh
gh api --method POST repos/OWNER/REPO/rulesets --input .github/main.ruleset.json
```

GitHub [merge queues](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/configuring-pull-request-merges/managing-a-merge-queue) are available for public organization repositories and eligible private Enterprise Cloud organization repositories. When a queue is unavailable, import a copy of the template **without** the `merge_queue` rule and set `strict_required_status_checks_policy` to `true`. Keep all other protections. The App detects [active branch rules](https://docs.github.com/en/rest/repos/rules#get-rules-for-a-branch) and uses a SHA-pinned squash merge for strict checks. If main advances, the agent may need to update the branch and recheck it. A loose check alone is insufficient.

## Conflicts, failures and rollback

- Use distinct file IDs and one optional sidecar per layer. The build generates the web index. No contributor edits a shared list of assets. The same physical location can host multiple works.
- Git stops conflicting edits to the same lines or binary. Preserve both versions until intent is clear. The agent should fetch current main, resolve the change locally, show a revised preview and submit only after approval. A new branch and replacement PR avoid force-pushing over other work.
- The queue reruns the gate with earlier queued PRs present. Two changes may merge cleanly in Git and still create a duplicate ID or exceed a browser budget together. Fix the failing change, then retest. Keep mixed code and world changes in separate queue batches if the combined diff is rejected.
- The gate does not judge art, spatial overlap, licenses, creator consent, or whether a deletion is desirable. Use public discussion, report abuse and keep backups of the repository. To recover a world change, restore its prior files on a new branch and send a normal content PR. For urgent incidents, pause automatic merges and redeploy the last known good revision using the host's recovery procedure.
- A failed web test blocks a new Pages deployment. The workflow also stores the offline build for 14 days. If a host swaps revisions, retain previous hash-addressed assets long enough for already-open sessions to finish fetching them.

## Rehearse locally

```sh
npm run verify
npm run test:browser
npm run test:handoff
npm run test:web
```

The tests use generated data in disposable workspaces. They exercise an individually valid pair of PRs that fails when combined, a stale approval, renamed paths, queue and strict policies, lazy loading, offline comparisons and submission without network access. They cannot prove that a particular repository's permissions, App installation or Pages environment are correct. Verify those with a test PR before opening the repository to contributors.
