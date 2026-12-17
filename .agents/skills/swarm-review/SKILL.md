---
name: swarm-review
description: Review RimWebSort changes against a base branch for introduced correctness, safety, performance and maintainability defects.
---

# Swarm code review

1. Read AGENTS.md and applicable scoped instructions. Check the requested base and inspect the diff independently.
2. Use focused parallel investigators only for separable areas, with at most three agents plus the lead. Each agent must report concrete changed lines, behavior and evidence; the lead deduplicates and verifies findings.
3. Report only actionable issues introduced by the change. Prefer no findings over speculative feedback. Do not fix code unless the user asks.
4. Put inline findings on the shortest useful changed-line range. State the affected file and scenario, and explain the impact concisely. Use priority labels only when they help communicate severity.
5. If no actionable issues remain, say so briefly and mention any material review limitation.
