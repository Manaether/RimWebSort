# Development handoff

This file is the short resume point for work that spans sessions. Keep detailed proposals in [ROADMAP.md](ROADMAP.md) and project-wide instructions in [AGENTS.md](AGENTS.md).

## Current state

- **Branch** — `main`
- **Current milestone** — M2, Reliability
- **Active roadmap items** — Duplicate package-ID research complete (see In progress). Next: update quarantine (`45`) using the user-resolves-duplicates model.
- **Last updated** — `2026-12-21`
- **Roadmap status** — M1 numbered items complete (`Extended filters` awaiting M3 `texture:` scans). M2 Waves 1–2 (`01`, `02`, `08`, `12`, `14`, `16`) complete. Later Swarms verified `03`, `06`, `13`, freeze history, `34` and `49`.

## Next session

1. Run `git status -sb` first. The workspace on `main` at `a035881` includes uncommitted features and untracked source, tests and installer files. Resume in this working tree. A fresh clone lacks those changes.
2. Read `AGENTS.md` and the [remaining M2 check](ROADMAP.md#next-swarm-assignment). The duplicate package-ID investigation is recorded under In progress: the winning folder is not publicly documented and can only be verified with a controlled real-game launch, which is out of scope for mocked launches. Proceed to `45` with the user-resolves-duplicates model and keep the uncertainty visible.
3. Review with `$swarm-review` or `/swarm-review`. Keep automatic switching off and #45 open until the copy management prerequisite is verified.

## In progress

The main page reorganization and prior roadmap work landed in `a035881`.
The latest Swarm changes remain in the working tree. Six proposed additions are tracked as `45`–`50`.

- **49 · Portable modpacks** — Use **Lists & saves → Mod packs** to export a draft or saved pack and preview an imported JSON file or pasted JSON. The new profile option requires Core. Settings default to none. HTTP tests used separate sender and recipient libraries. Browser checks via pasted JSON confirmed missing local and dependency warnings, both save options, unchanged draft, settings selection and staged profile preview. The native file chooser timed out during the first browser check. Automated tests cover the File and Blob readers.

- **03 and 13** — Profiles and snapshots share a preview, settings validation, backup and rollback. Browser checks on a disposable library covered saving a profile, switching from one mod to two, copying mod files and recovering the previous one-mod draft. HTTP coverage includes portable import/export, path rejection, stale previews and restoring the original profile.
- **06 and 34** — Verified file bursts and automatic refresh on disposable libraries. Adding a fourth mod preserved the unsaved draft, selection and Undo in the browser. The opt-in 512-mod benchmark compared a warm one-folder change to a full scan for exact equality. Median times in one run were 4.46 ms warm, 259.55 ms uncached, 335.53 ms cold and 219.90 ms manual. Run with `$env:RWS_SCAN_BENCHMARK = '1'; npm.cmd test`.
- **Frozen copies** — Tests cover file differences, failed staging, restoring earlier versions and unmanaged duplicates. RimWorld's actual choice remains uncertain with identical package IDs. The launch check warns in this case. Resolve this before enabling unattended updates.
- **M2 duplicate package-ID research (2026-12-21)** — Evidence from game logs, RimSort, RimPy and community guides: RimWorld deterministically ignores duplicate package IDs and logs every candidate path (`Tried loading mod with the same packageId multiple times … Ignoring the duplicates`, seen in HugsLib logs for 1.4–1.6, Ludeon forum and Reddit threads). No public source documents which folder wins per game version; neither RimSort nor RimPy claims to know — both flag the conflict and ask the user to resolve it (RimSort issue #659 bulk duplicate handling; Void Archives duplicate-mods guidance). Decision: do not hardcode a winner. Diagnostics now state that RimWorld loads only one copy without reporting which, and resolution is routed to the user via `45`. Remaining unknown: the actual winning folder on a specific version — verifiable only through a controlled real-game launch with a disposable library, which mocked launches cannot provide.
- **Separate follow-up** — Verify the Windows updater in a disposable Git clone. Check dirty and diverged checkouts, failed builds and successful fast-forwards.
- **M2 launch checks** — `inspectLaunch` in `server/src/services/launchCheck.ts` binds each order to its installed candidates and launch settings. Run and bisect use the same review. Stale draft saves and launches are rejected. The browser fixture showed both local and Workshop paths, changed from “Draft and saved” to “Saved only” after deactivation, and dismissed both reviews on Cancel.
- **Checks** — Typecheck, production build, 191 Vitest tests with the opt-in benchmark, two simulated Steamworks tests and `git diff --check` passed. Vite warns about the main bundle size. No live Steam actions or actual game launches.

## Decisions and blockers

- Snapshots have no automatic expiry. File copies are opt-in and restored manually. Decide whether to add storage limits.
- Select authoritative community database sources before implementing independent database updates.
- Automatic actions should be opt-in and previewed.

## Recent handoff

Completed Milestone M2 Wave 2 (after Milestone M1, M2 Wave 1, and the ColonyTogether Compatibility & Network Evidence Analyzer) without modifying user RimWorld/Workshop/save/config directories or performing live Steam calls in tests:

- **02 · Mod update tracker** — `shared/types.ts`, `server/src/config.ts` (`mod-history.json`), `server/src/engine/updateTracker.ts`, `server/src/routes/catalog.ts` (`GET /api/updates` + snapshot reconciliation), `server/src/routes/actions.ts` (`recordLaunchSnapshot` on launch), `client/src/api.ts`, `client/src/components/modals/UpdatesModal.tsx`, `client/src/components/TopBar.tsx`, and `client/src/App.tsx` compare local/Workshop metadata against previous scans and last launch, track install/update/removal dates, and distinguish `upstream_update`, `local_edit`, and `generated_dds_only` (via `dataDir/textures/<sha256>.json`).
- **12 · Reusable mod packs** — `shared/types.ts`, `server/src/config.ts` (`mod-packs.json`), `server/src/routes/settings.ts` (`GET/PUT /api/mod-packs`), `server/src/routes/catalog.ts`, `client/src/utils/modPacks.ts`, `client/src/components/modals/ModPacksModal.tsx`, `client/src/hooks/useModManager.ts`, `client/src/components/TopBar.tsx`, and `client/src/App.tsx` manage reusable packs with recursive dependency preview on enable, protection for mods shared with other active packs and `lockDeactivate` mods on removal, and single-step undoable apply.
- **16 · Automatic categorization** — `client/src/utils/autoCategorize.ts`, `client/src/components/modals/AutoCategorizeModal.tsx`, `client/src/components/TopBar.tsx`, and `client/src/App.tsx` suggest editable tags with reasons from metadata, dependencies, assemblies, and descriptions while strictly preserving existing manual tags.
- **ColonyTogether MP Analyzer & prior M2/M1 work** — `server/src/engine/colonyTogetherAnalyzer.ts`, `server/src/routes/gameFiles.ts` (`POST /api/multiplayer/colony-together`), and `client/src/components/modals/MultiplayerModal.tsx` analyze multiplayer diagnostic evidence; prior waves completed M1 (`04`, `09`, `10`, `11`, `15`, `17`, `18`, `Query parser`, `Saved searches`) and M2 Wave 1 (`01`, `08`, `14`, live `is:orphan`).

### Previous wave checks

- `npm.cmd run typecheck` — passed (exit 0).
- `npm.cmd test` — passed (32 test files, 146 tests).
- `npm.cmd run build` — passed (`vite build` + `tsc -p server/tsconfig.json`).
- `py -3 -B server/scripts/test_steamworks_ugc.py` — passed (2 simulated tests OK).
- Skipped: optional real `todds` integration test (not run).
