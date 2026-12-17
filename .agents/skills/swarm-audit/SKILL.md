---
name: swarm-audit
description: Audit RimWebSort architecture, behavior, safety and maintainability with focused parallel investigation and actionable evidence.
---

# Swarm audit

1. Read AGENTS.md, PROGRESS.md, ROADMAP.md and inspect the current working tree. Clarify the requested audit boundary from the user's request.
2. Split independent areas across at most three agents plus the lead when useful. Give each investigator a specific subsystem and ask for evidence, affected files and reproducible scenarios. Keep audits read-only unless the user also requested fixes.
3. Inspect shared contracts, duplicated logic and enums, UI-to-server flows, filesystem boundaries, external operations, failure handling and existing tests where relevant.
4. Verify each candidate in the code. Report only discrete, actionable findings introduced by the inspected change or relevant to the requested audit. Include file and function/line context, impact and priority when useful.
5. If there are no actionable findings, state that directly. Summarize coverage and limitations without presenting guesses as defects.
