---
name: session-handoff
description: Preserve RimWebSort task state in PROGRESS.md so another session can resume without repeating investigation.
---

# Session handoff

1. Read AGENTS.md, PROGRESS.md, ROADMAP.md and inspect git status and recent commits.
2. Update PROGRESS.md with the branch, current milestone and roadmap item, completed work, active work, decisions, blockers, checks run and checks still needed.
3. Write the next action as a specific instruction, including the roadmap ID and suggested skill such as $swarm-implement or $swarm-review.
4. Record useful file paths and shared interfaces for continuity. Keep private machine paths, account identifiers and local configuration out of tracked notes.
5. Change ROADMAP.md checkboxes only when acceptance checks have passed. Keep the handoff short; detailed product scope belongs in ROADMAP.md.
6. Do not commit or push unless the active user request authorizes it.
