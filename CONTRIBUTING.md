# Contribute to the world

Decide what you want to make. Any layer can be first, including an environment, a single object or a whole scene. There is no reserved land. You can build beside, above, below or together with someone else's work. Describe intentional overlaps and discuss edits affecting other people in the PR.

## Describe the change

1. Choose **Copy agent prompt** in the viewer. To include a reference point, double-click a surface or change the camera target. To work on a specific layer, copy the prompt from its inspector.
2. Paste the prompt into your coding agent with your idea and preferred public credit. You can describe an entire environment, make a small change or collaborate on an existing layer.
3. Your coding agent works locally and shows you **Before** and **After**, the proposed public description, credits and target repository. Request changes until the preview matches your idea.
4. Approve that version once. Your agent pushes the previewed commit to your fork, opens the pull request and gives you its link. A passing content PR can merge and publish automatically, including changes to existing work, removals and shared settings.

## What the agent handles

The [agent instructions](AGENTS.md) cover the branch, local tools, checks and PR. Your agent can write a USDA layer or generate a GLB in code, set its position, and adjust the shared view if you request it. It can use assets you provide directly in the project. The [format guide](docs/format.md) describes the file types, transforms and browser budget.

The agent runs `npm run contribute -- prepare` to produce `dist/contribution/index.html` and screenshots. It uses `npm run contribute -- submit --approved <preview-id>` only after you agree. The preview ID ties the submission to the specific files, commit, public text and destination. The submission tool needs Git push access and an authenticated GitHub CLI or a locally configured `GH_TOKEN` for PR creation. Never paste credentials into a prompt.

## What happens on GitHub

[The pipeline](docs/pipeline.md) validates the proposed merge, builds a playable **world-review** artifact, checks browser budgets and opens the actual web build in Chromium. GitHub may ask a maintainer to start CI for a first-time contributor. A content PR must pass against the latest main. Conflicts, a newer base or failed checks stop the merge. A revised contribution needs a new local preview and approval.

Automation checks technical compatibility. Contributors are responsible for permission, attribution and the impact on other work. Discuss changes in the PR and propose a revert if needed. Any content-only PR can qualify, even if it was submitted outside the agent workflow.

Changes to the viewer, tooling, workflows and documentation need a separate PR with human review. Mixed changes fail the content check.
