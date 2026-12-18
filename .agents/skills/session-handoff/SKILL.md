---
name: session-handoff
description: Preserve RimWebSort task state in PROGRESS.md so another session can resume without repeating investigation.
---

# Session handoff

1. Open `RimWebSort` as the workspace root so Codex and Antigravity discover `AGENTS.md` and `.agents/skills/`. Read `AGENTS.md`, `PROGRESS.md`, `ROADMAP.md` and inspect `git status` and recent commits.
2. Update `PROGRESS.md` with branch, current milestone and roadmap item, completed work, active work, decisions, blockers, checks run and checks still needed.
3. Write the next action as a specific instruction with the roadmap ID and suggested skill for both hosts: Codex syntax (`$swarm-implement`, `$swarm-review`) and Antigravity invocation (`/swarm` with `swarm-implement`, or `/swarm-implement`).
4. Record useful file paths and shared interfaces for continuity; keep private machine paths, account identifiers and local configuration out of tracked notes.
5. Change `ROADMAP.md` checkboxes only when `AGENTS.md` acceptance checks have passed (`npm.cmd run typecheck`, `npm.cmd test`, `npm.cmd run build`, `py -3 -B server/scripts/test_steamworks_ugc.py`). Keep the handoff concise.
6. Do not commit or push unless the active user request authorizes it.
