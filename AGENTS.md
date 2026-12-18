# RimWebSort project guidance

## Start each task

- Read this file, `PROGRESS.md` and the relevant part of `ROADMAP.md` before implementing roadmap work.
- Check `git status -sb` first. Preserve existing edits and user data.
- For a roadmap feature, identify its ID, dependencies, user-visible behavior and acceptance checks. Keep the roadmap and progress file current when work lands.
- The project skills in `.agents/skills/` define reusable implementation, audit, review, testing, research, release and handoff workflows.

## Swarm work

- When the user invokes a Swarm implementation or another skill that calls for parallel work, use up to three investigators plus the lead, for at most four agents total.
- The lead owns integration, shared contracts and final verification. Give each agent a bounded scope with explicit files and acceptance conditions. Avoid concurrent ownership of the same files.
- Agents share the working tree. Do not have agents create competing commits. Inspect every contribution before integration.
- Send concise progress updates during longer tasks. If delegation is unavailable, continue serially and record that in the handoff.

### Agent hosts (Codex and Antigravity)

- Open `RimWebSort` as the workspace root so both Codex and Antigravity auto-discover `AGENTS.md` and `.agents/skills/*/SKILL.md`.
- Codex invokes project skills via `$skill-name` (e.g. `$swarm-implement`).
- Antigravity invokes project skills via `/swarm` + skill name (or `/<skill-name>`) and maps the lead + up to 3 technical workers onto Antigravity's `swarm` tool (plus an optional `monitor` if configured) with non-overlapping file ownership (or `workspace:"share"` when `RimWebSort` is the active repository root).
- Keep `agents/openai.yaml` intact for Codex and keep `SKILL.md` YAML frontmatter restricted to `name` and `description` for cross-host compatibility.

## Project map

- `shared/` holds client/server contracts, constants and URL helpers. Prefer one shared source of truth.
- `client/src/hooks/` owns React state. `client/src/services/` coordinates client operations. `client/src/components/` holds UI.
- `server/src/routes/` registers HTTP handlers by domain. `server/src/services/` handles filesystem and catalog operations. `server/src/engine/` contains dependency, sorting and diagnostic logic.
- `server/scripts/steamworks_ugc.py` is the Steamworks helper. Texture conversion uses the optional local todds installation in ignored `tools/todds/`.
- The app binds to loopback. Development serves Vite on 5173 and the API on 4174. Production serves the built app and API on 4173.

## Verification

Run the checks relevant to the change. The full project checks are:

```powershell
npm.cmd run typecheck
npm.cmd test
npm.cmd run build
py -3 -B server/scripts/test_steamworks_ugc.py
```

The Python Steamworks tests use simulated callbacks. Real todds conversion is optional and its integration test runs only when the tool is installed. Report any check that could not run.

## Data and privacy

- Never run destructive checks against the user's configured RimWorld, Workshop, save or configuration directories. Use disposable fixtures and temporary directories.
- Mock Steam account operations. Do not subscribe, unsubscribe, publish or message externally unless the active request authorizes that exact action.
- Keep personal machine paths, account identifiers and local configuration out of tracked files and logs.
- Keep originals and provide a clear preview or recovery path for new file transformations.

## Git and releases

- Do not discard user changes or rewrite shared history.
- Stage only task-related files. Commit and push only when the active request asks for them.
- Follow `ROADMAP.md` for feature scope. Keep `CHANGELOG.md`'s Unreleased section current for user-facing changes.
- Tags matching `v*` trigger the GitHub release workflow. Check the package version, tests and build before preparing a tag.
