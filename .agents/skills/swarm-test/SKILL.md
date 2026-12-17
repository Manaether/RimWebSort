---
name: swarm-test
description: Select and run relevant RimWebSort checks, safely reproduce failures and report verified coverage.
---

# Swarm testing

1. Read AGENTS.md, inspect the working tree and identify the code paths affected by the request.
2. Choose checks proportionate to the change. The project suite includes npm.cmd run typecheck, npm.cmd test, npm.cmd run build and py -3 -B server/scripts/test_steamworks_ugc.py.
3. For independent subsystems, agents may investigate test coverage in parallel, but keep test runs and shared edits coordinated. Use at most three agents plus the lead.
4. Use temporary fixtures for mod files and mock Steam operations. Do not run destructive checks against configured game, Workshop, save or settings directories. Optional todds integration is only available when the local tool is installed.
5. Report the exact commands run and their outcomes. Clearly identify checks skipped and why. Do not claim a check passed if it was not run.

Fix failures only when the user requested implementation or fixes; otherwise report them as findings.
