---
name: swarm-audit
description: Audit RimWebSort architecture, behavior, safety and maintainability with focused parallel investigation and actionable evidence.
---

# Swarm audit

1. Ensure `RimWebSort` is the workspace root, read `AGENTS.md`, `PROGRESS.md`, `ROADMAP.md` and inspect the working tree. Clarify the audit boundary from the user's request.
2. Split independent subsystems across up to 3 technical workers plus the lead/coordinator with strict non-overlapping file/area ownership: use Codex multi-agent delegation, or in Antigravity invoke the `swarm` tool (or `invoke_subagent` for a single delegated step). Keep audits read-only unless fixes are requested.
3. Inspect shared contracts, duplicated logic/enums, UI-to-server flows, filesystem boundaries, disposable fixture safety, external operations, failure handling and existing tests (referencing `AGENTS.md` checks: `npm.cmd run typecheck`, `npm.cmd test`, `npm.cmd run build`, `py -3 -B server/scripts/test_steamworks_ugc.py`).
4. Verify each candidate in code and report only discrete, actionable findings with file, function/line context, impact and priority.
5. If no actionable findings exist, state that directly and summarize coverage and limitations without guesses. Do not commit or push unless requested.
