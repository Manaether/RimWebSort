---
name: swarm-release
description: Prepare a checked RimWebSort release with version, changelog, packaging and clear publication boundaries.
---

# Swarm release

1. Ensure `RimWebSort` is the workspace root, then read `AGENTS.md`, `PROGRESS.md`, `CHANGELOG.md`, `package.json` and the release workflow. Inspect branch, status and version tags before changing release files.
2. Confirm the intended release version from the user's request and project state; update version and changelog only within requested scope.
3. If parallelizing release verification or packaging checks, use up to 3 technical workers plus the lead/coordinator with strict non-overlapping file ownership: use Codex multi-agent workflows, or in Antigravity invoke the `swarm` tool (or `invoke_subagent` for a single delegated step).
4. Run all `AGENTS.md` checks (`npm.cmd run typecheck`, `npm.cmd test`, `npm.cmd run build`, `py -3 -B server/scripts/test_steamworks_ugc.py`) before preparing release artifacts, using only disposable test fixtures and mocked Steam data.
5. Inspect packaged files to ensure startup instructions, required scripts and license/attribution files are included, and report unbundled optional tools.
6. Commit, tag, push, create a release or publish assets only when explicitly authorized by the active user request. Update `PROGRESS.md` with version, checks, artifact path and remaining actions.
