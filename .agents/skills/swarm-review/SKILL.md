---
name: swarm-review
description: Review RimWebSort changes against a base branch for introduced correctness, safety, performance and maintainability defects.
---

# Swarm code review

1. Ensure `RimWebSort` is the workspace root and read `AGENTS.md` and applicable scoped instructions. Check the requested base and inspect the diff independently.
2. Use up to 3 technical workers plus the lead/coordinator for separable areas with strict non-overlapping file/area ownership: use Codex multi-agent workflows, or in Antigravity invoke the `swarm` tool (or `invoke_subagent` for a single delegated step). Workers report concrete changed lines, behavior and evidence; the lead deduplicates and verifies findings.
3. Report only actionable issues introduced by the change, preferring no findings over speculative feedback. Keep reviews read-only and do not fix, commit or push unless requested.
4. Check adherence to disposable test fixtures and `AGENTS.md` verification commands (`npm.cmd run typecheck`, `npm.cmd test`, `npm.cmd run build`, `py -3 -B server/scripts/test_steamworks_ugc.py`).
5. Put inline findings on the shortest useful changed-line range with file, scenario, concise impact and priority when helpful; otherwise confirm no actionable issues remain and note material limitations.
