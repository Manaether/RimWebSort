---
name: swarm-implement
description: Implement the next RimWebSort roadmap feature using bounded parallel work, shared contracts, integration and project checks.
---

# Swarm implementation

1. Read the root AGENTS.md, PROGRESS.md, ROADMAP.md and the relevant code. Check the branch and working tree; preserve existing edits.
2. Resolve the requested roadmap ID. If the user asks to resume or start the next item, choose the first unfinished item in the earliest active milestone. Confirm dependencies and acceptance checks before editing.
3. For work that benefits from parallelism, use at most three agents plus the lead. Assign separate files and concrete acceptance conditions. The lead owns shared contracts, integration and final checks. If delegation is unavailable or the task is too coupled, work serially.
4. Implement the user-visible behavior and regression coverage. Keep filesystem changes reversible, use disposable fixtures and mock Steam account operations.
5. Run relevant project checks from AGENTS.md. Do not mark an item complete until its acceptance checks pass.
6. Update ROADMAP.md, PROGRESS.md and CHANGELOG.md as appropriate. Record skipped checks and unresolved decisions.

Commit or push only when the active user request authorizes it.
