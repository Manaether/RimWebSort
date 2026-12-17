---
name: swarm-release
description: Prepare a checked RimWebSort release with version, changelog, packaging and clear publication boundaries.
---

# Swarm release

1. Read AGENTS.md, PROGRESS.md, CHANGELOG.md, package.json and the release workflow. Inspect branch, status and version tags before changing release files.
2. Confirm the intended release version from the user's request and project state. Update version and changelog only within the requested scope.
3. Run typecheck, tests, Python Steamworks simulation and production build before preparing release artifacts. Use only disposable test data.
4. Inspect the packaged file list and ensure startup instructions, required scripts and license/attribution files are included. Report optional tools that are not bundled.
5. Commit, tag, push, create a release or publish assets only when explicitly authorized by the active user request. A request to prepare a release alone does not authorize publication.
6. Update PROGRESS.md with the resulting version, checks, artifact path and remaining release actions.
