# Contribute to the world

Decide what you want to make. Any layer can be first, including an environment, a single object or a whole scene. There is no reserved land. You can build beside, above, below or together with someone else's work. Describe intentional overlaps and discuss edits affecting other people in the PR.

## Describe the change

1. Choose **Copy agent prompt** in the viewer. To include a reference point, double-click a surface or change the camera target. To work on a specific layer, copy the prompt from its inspector.
2. Paste the prompt into your coding agent with your idea and preferred public credit. You can describe an entire environment, make a small change or collaborate on an existing layer.
3. Ask the agent to work in a fork and show you its preview. Open the **Before** and **After** views and describe any adjustments you want.
4. When you’re ready, authorize your agent to submit the PR. The change becomes part of the shared world after review, merge and redeployment.

## What the agent handles

The [agent instructions](AGENTS.md) cover the branch, local tools, checks and PR. Your agent can write a USDA layer or generate a GLB in code, set its position, and adjust the shared view if you request it. It can use assets you provide directly in the project. The [format guide](docs/format.md) describes the file types, transforms and browser budget.

The agent checks the scene and produces a local preview at `dist/preview/index.html`. GitHub Actions prepares a playable **world-review** artifact with screenshots and a change report for each content PR.

## Reviewing together

Review the idea in context. Check whether contributors have permission to share their work, whether credit is clear, and who else is affected. A change to a skyline, an existing layer or the shared camera may be intentional. Ask the author about it. Feedback and decisions belong in the public PR discussion. Technical checks measure browser compatibility. The community decides artistic questions.

Changes to the viewer or tooling can be proposed in separate PRs. Keep application code separate from content so reviewers can evaluate it before running it.
