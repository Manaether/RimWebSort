---
name: swarm-test
description: Select and run relevant RimWebSort checks, safely reproduce failures and report verified coverage.
---

# Swarm testing

1. Ensure `RimWebSort` is the workspace root, read `AGENTS.md`, inspect the working tree and identify affected code paths.
2. Choose checks proportionate to the change from the `AGENTS.md` suite: `npm.cmd run typecheck`, `npm.cmd test`, `npm.cmd run build` and `py -3 -B server/scripts/test_steamworks_ugc.py`.
3. For independent subsystems, use up to 3 technical workers plus the lead/coordinator with strict non-overlapping file/scope ownership: use Codex multi-agent workflows, or in Antigravity invoke the `swarm` tool (or `invoke_subagent` for a single delegated step). Keep test execution and shared edits coordinated by the lead.
4. Use disposable temporary fixtures for mod files and mock Steam operations; never touch configured game, Workshop, save or settings directories. Optional `todds` integration runs only when installed locally.
5. Report exact commands run and outcomes, clearly noting any skipped checks and reasons. Never claim an unrun check passed.

Fix failures, commit or push only when explicitly requested by the user.
