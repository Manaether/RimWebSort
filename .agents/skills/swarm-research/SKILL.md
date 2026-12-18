---
name: swarm-research
description: Research current RimWorld mod-management tools and user needs, then turn sourced findings into prioritized recommendations.
---

# Swarm research

1. Ensure `RimWebSort` is the workspace root, read `AGENTS.md` and `ROADMAP.md`, and identify the question, feature area and decision the research should inform.
2. Research current information using primary project documentation, repositories and issue trackers where possible; record publication or access dates for time-sensitive claims.
3. Parallelize independent competitors, technical options or user-request areas across up to 3 technical workers plus the lead/coordinator with strict non-overlapping topic/file ownership: use Codex multi-agent workflows, or in Antigravity invoke the `swarm` tool (or `invoke_subagent` for a single delegated step). Require direct sources and separate verified facts from inference.
4. Compare options against RimWebSort's architecture, Windows-first use, privacy, reversible filesystem behavior, disposable test fixture expectations and `AGENTS.md` checks (`npm.cmd run typecheck`, `npm.cmd test`, `npm.cmd run build`, `py -3 -B server/scripts/test_steamworks_ugc.py`).
5. Present a concise recommendation with source links. Modify `ROADMAP.md`, commit or push only when explicitly requested by the user.
