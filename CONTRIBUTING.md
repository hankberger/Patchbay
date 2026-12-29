# Contribute to the world

Decide what you want to make. Any layer can be first, including an environment, a single object or a whole scene. There is no reserved land. You can build beside, above, below or together with someone else's work. Describe intentional overlaps and discuss edits affecting other people in the PR.

## With a coding agent

1. Fork the repository and open your fork in your agent.
2. Choose **Copy agent prompt** in the viewer. You can double-click a surface or use the coordinate control first to include a reference point.
3. Paste the prompt alongside your idea and preferred public credit. The instructions in [AGENTS.md](AGENTS.md) explain how to prepare a change.
4. Try the generated preview. Ask the agent to open the PR when you are ready.

If you'd like to invite someone else to make an idea, open a repository issue and include the view link. You can participate through feedback, curation and reviews too.

## With a model

Choose **Open GLB** or drop a GLB on the viewer. Move the preview numerically or choose **Pick point** to set its origin at a surface. The selector ignores the preview itself. Empty space intersects the Y = 0 reference plane. You can still set any vertical position. Adjust rotation and scale, enter an optional credit, and choose **Download PR files**. The model stays on your device.

Unzip in your fork. Check for existing files with the same name before copying. The ZIP contains your original GLB plus a text placement file under `world/`. Run the checks below. Reloading the browser discards an unsaved preview.

## With your own tools

Use Node 24.12 or newer and a WebGL 2 browser. Start on a branch based on a recent main.

```sh
npm ci --ignore-scripts
git switch -c contribution/my-change
npm run world -- list
npm run dev
```

Copy a self-contained GLB or USDA layer to `world/`. Use a lowercase ID that is easy to identify. To copy a file from elsewhere and create optional metadata, use the importer. Replace the path, ID and credit with your own.

```sh
npm run world -- add ../work.glb --id my-layer --by "Public credit" --at 0,0,0
```

The [format guide](docs/format.md) covers placement, materials, animation and shared surroundings. You can propose any number of interrelated changes in one PR within the browser's resource budget. Local generators and working files can stay in the ignored `tmp/` directory. Only the resulting data goes into a world PR.

## Review and submit

```sh
npm run check
npm run world -- preview
```

Open `dist/preview/index.html` and toggle **Before** and **After**. If you have an upstream remote, use `npm run world -- preview --base upstream/main` after fetching it. The preview includes uncommitted files in `world/`. With no local main it compares against an empty scene. You can pass a layer ID after `preview` to start there.

Stage the intended files and inspect the diff. Commit and push to your own fork. Open a pull request against main. Include credits, rights to redistribute the work, changes to other people's contributions and anything reviewers should look at. Keep unrelated changes separate. GitHub Actions prepares a playable **world-review** artifact, a machine-readable report and screenshots.

For a local check of committed changes run `npm run review -- main HEAD --photos`. The base must be an ancestor. Update your branch first if main has advanced.

## Reviewing together

Review the idea in context. Check whether contributors have permission to share their work, whether credit is clear, and who else is affected. A change to a skyline, an existing layer or the shared camera may be intentional. Ask the author about it. Feedback and decisions belong in the public PR discussion. Technical checks measure browser compatibility. The community decides artistic questions.

Changes to the viewer or tooling can be proposed in separate PRs. Keep application code separate from content so reviewers can evaluate it before running it.
