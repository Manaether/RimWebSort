---
name: swarm-implement
description: Implement the next RimWebSort roadmap feature using bounded parallel work, shared contracts, integration and project checks.
---

# Swarm implementation

1. Open `RimWebSort` as the workspace root so Codex and Antigravity discover `AGENTS.md` and `.agents/skills/`. Read `AGENTS.md`, `PROGRESS.md`, `ROADMAP.md` and relevant code; check branch/status and preserve existing edits.
2. Resolve the requested roadmap ID (or first unfinished item in the earliest active milestone). Confirm dependencies and acceptance checks before editing.
3. For parallel work, use up to 3 technical workers plus the lead/coordinator with strict non-overlapping file ownership: in Codex use native multi-agent delegation; in Antigravity the lead/coordinator may invoke the `swarm` tool (or `invoke_subagent` for a single delegated step). Lead owns shared contracts, integration and final checks; work serially if coupled or unavailable.
4. Implement user-visible behavior and regression coverage using disposable fixtures and mocked Steam operations.
5. Run relevant `AGENTS.md` checks (`npm.cmd run typecheck`, `npm.cmd test`, `npm.cmd run build`, `py -3 -B server/scripts/test_steamworks_ugc.py`) before marking any item complete.
6. Update `ROADMAP.md`, `PROGRESS.md` and `CHANGELOG.md` as appropriate; record skipped checks and open decisions.

Commit or push only when explicitly authorized by the active user request.
