# Changelog

User-facing changes are recorded here. Entries in Unreleased move under a version heading when a release is prepared.

## Unreleased

- Group main page tools into Library, Lists & saves and Diagnostics. Put sorting and history in the list headers, bulk actions below each selection and mod removal in the inspector menu.

- Group `#`-delimited save folders (e.g., `myfolder#mysavename` from save mods) into collapsible folders with filter search and folder/flat toggle in `SavesModal`.

- Add mod update tracker comparing local and Workshop metadata against previous scans and last launch, tracking install/update/removal dates, and distinguishing upstream updates from local edits and RimWebSort-generated DDS files (`UpdatesModal`).
- Add reusable mod packs (`mod-packs.json`) with recursive dependency preview on enable and shared-pack protection on removal in a single undoable edit (`ModPacksModal`).
- Add automatic categorization suggesting editable tags with reasons from metadata, dependencies, assemblies, and descriptions while preserving existing manual tags (`AutoCategorizeModal`).
- Add ColonyTogether (`RimWorld Multiplayer` / `3825809806`) compatibility and network evidence analyzer (`MP` modal) reading `mod-scan.json`, `settings-self-changing.json`, and `NetworkEvidence/generic-problems.json` with mod attribution, risk classification, and one-click Workshop ID export.

- Add smart dependency manager previewing recursive installed and missing dependencies on activation (with Steam Workshop subscribe support), suggesting orphaned dependencies on deactivation while protecting shared and manually enabled mods, and wiring live `is:orphan` search.
- Add read-only save compatibility checker comparing `.rws` saves against the current draft and installed library with explicit unknown version flags, missing mod links, and save load-order restoration modes.
- Add advanced list comparison across current draft, saved `ModsConfig.xml`, and saved profiles showing added, removed, reordered, updated, and replaced mods with explicit version certainty and selective merging.
- Resolve game logs across `Logs/Player.log`, `Player.log`, `latest.log`, `latest`, folder paths, and `-logfile` launch arguments in the log analyzer.

- Add collapsible mod groups per profile (`mod-groups.json`) with create, rename, delete, collapse/expand-all, and preserved membership across sorting, filtering, saving, and saved-list profile switches.
- Add independent mod protection flags (`Pin Position`, `Lock Active`, `Lock Delete`) enforced across drag, keyboard (`Alt+Up`/`Alt+Down`), rail, deactivation, deletion, and auto-sort with mandatory-rule conflict explanations.
- Add favorite mod starring on mod rows, inspector, and context menu with a toolbar filter and `is:favorite` search support.
- Add bulk operations modal for applying tags, row colors, workshop freezing, and texture optimization/restoration to selected mods with eligible/skipped previews, live progress, and per-item failure reporting.
- Add pre-launch validation dialog checking unsaved draft changes, missing/inactive dependencies, incompatibilities, and critical errors before launching RimWorld (stopping launch if saving fails and preserving the bisect workflow).
- Add advanced search query parser (quoted values, negation, structured operators, parse error and unknown-data feedback) and saved searches with active filter chips.
- Add multi-row drag reordering for active mods with single-step undo/redo and filtered-list preservation.
- Add accessible row context menu (right-click and `ContextMenu` / `Shift+F10`) for activation, inspection, quick tagging, freezing, folder/About.xml access, Steam links, and removal/deletion.
- Add a prioritized product roadmap and a persistent Swarm handoff for future sessions.
- Add project skills for implementation, audit, review, testing, research, release preparation and session handoff.
- Document dual Codex and Antigravity host support in `AGENTS.md` and `.agents/skills/`.
- Add GitHub Actions for pull request checks, main branch builds and tagged Windows releases.
