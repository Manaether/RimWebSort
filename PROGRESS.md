# Development handoff

This file is the short resume point for work that spans sessions. Keep detailed proposals in [ROADMAP.md](ROADMAP.md) and project-wide instructions in [AGENTS.md](AGENTS.md).

## Current state

- **Branch** — `main`
- **Current milestone** — M2, Reliability
- **Active roadmap item** — M2 continuing (`01`, `02`, `08`, `12`, `14`, `16` complete; `06`, `13`, `Versioned freezing`, and decision-gated `03`/`26` open)
- **Last updated** — `2026-12-18`
- **Roadmap status** — M1 numbered items complete (`Extended filters` awaiting M3 `texture:` scans); M2 Waves 1–2 (`01`, `02`, `08`, `12`, `14`, `16`) complete.

## Next session

1. Read `AGENTS.md`, this file and the remaining Milestone M2 items in `ROADMAP.md` (`06 · Automatic library refresh`, `13 · Playthrough profiles`, `Versioned freezing`).
2. Check the current branch and working tree (`git status -sb`).
3. Use `$swarm-implement` (Codex) or `/swarm` + `swarm-implement` (Antigravity) to finish M2 with non-overlapping ownership, wiring remaining Extended filters (`texture:` scan data from M3) as those data sources land.
4. Update this file and the relevant roadmap checkboxes as features pass their acceptance checks.

## In progress

None.

## Decisions and blockers

- Snapshot retention and storage limits need a product decision before implementing snapshots.
- Select authoritative community database sources before implementing independent database updates.
- Automatic actions should be opt-in and previewed.
- These questions do not block the first M1 assignment.

## Recent handoff

Completed Milestone M2 Wave 2 (after Milestone M1, M2 Wave 1, and the ColonyTogether Compatibility & Network Evidence Analyzer) without modifying user RimWorld/Workshop/save/config directories or performing live Steam calls in tests:

- **02 · Mod update tracker** — `shared/types.ts`, `server/src/config.ts` (`mod-history.json`), `server/src/engine/updateTracker.ts`, `server/src/routes/catalog.ts` (`GET /api/updates` + snapshot reconciliation), `server/src/routes/actions.ts` (`recordLaunchSnapshot` on launch), `client/src/api.ts`, `client/src/components/modals/UpdatesModal.tsx`, `client/src/components/TopBar.tsx`, and `client/src/App.tsx` compare local/Workshop metadata against previous scans and last launch, track install/update/removal dates, and distinguish `upstream_update`, `local_edit`, and `generated_dds_only` (via `dataDir/textures/<sha256>.json`).
- **12 · Reusable mod packs** — `shared/types.ts`, `server/src/config.ts` (`mod-packs.json`), `server/src/routes/settings.ts` (`GET/PUT /api/mod-packs`), `server/src/routes/catalog.ts`, `client/src/utils/modPacks.ts`, `client/src/components/modals/ModPacksModal.tsx`, `client/src/hooks/useModManager.ts`, `client/src/components/TopBar.tsx`, and `client/src/App.tsx` manage reusable packs with recursive dependency preview on enable, protection for mods shared with other active packs and `lockDeactivate` mods on removal, and single-step undoable apply.
- **16 · Automatic categorization** — `client/src/utils/autoCategorize.ts`, `client/src/components/modals/AutoCategorizeModal.tsx`, `client/src/components/TopBar.tsx`, and `client/src/App.tsx` suggest editable tags with reasons from metadata, dependencies, assemblies, and descriptions while strictly preserving existing manual tags.
- **ColonyTogether MP Analyzer & prior M2/M1 work** — `server/src/engine/colonyTogetherAnalyzer.ts`, `server/src/routes/gameFiles.ts` (`POST /api/multiplayer/colony-together`), and `client/src/components/modals/MultiplayerModal.tsx` analyze multiplayer diagnostic evidence; prior waves completed M1 (`04`, `09`, `10`, `11`, `15`, `17`, `18`, `Query parser`, `Saved searches`) and M2 Wave 1 (`01`, `08`, `14`, live `is:orphan`).

### Verified checks

- `npm.cmd run typecheck` — passed (exit 0).
- `npm.cmd test` — passed (32 test files, 146 tests).
- `npm.cmd run build` — passed (`vite build` + `tsc -p server/tsconfig.json`).
- `py -3 -B server/scripts/test_steamworks_ugc.py` — passed (2 simulated tests OK).
- Skipped: optional real `todds` integration test (not run).
