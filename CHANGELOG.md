# Changelog

User-facing changes are recorded here. Entries in Unreleased move under a version heading when a release is prepared.

## Unreleased

- Show circular mod artwork on graph nodes once they are large enough, with fallback icons for missing previews. Reuse shared dependency paths in the overview and show directional links when hovering or selecting a mod.

- Limit dependency graph labels and icons to the viewport, with a small buffer while panning. Mouse-wheel zoom updates once per animation frame.

- Group related mods into branches across multi-row dependency bands. Hidden tiers collapse so the first visible tier moves to the center. Show all restores the full wheel. Drag to pan without selecting text, scroll mod details independently of graph zoom, and click the popup body to deselect.

- Harden Workshop downloads and subscriptions found in review: download and status-poll requests split automatically at the 100-ID server limit, queued items that never start stay queued instead of freezing as failed, overflow items from a bulk download stay queued (not falsely "downloading"), and the Workshop browser's subscription badges drop ids unsubscribed on Steam instead of only growing. The dashboard cycle count now comes from the dependency graph and clicking it opens the graph; the broken-folders row opens the diagnostics drawer on the broken-folders tab.

- Add a dashboard under Library → Dashboard: one summary of library health, pending updates from the update tracker, conflict counts, storage by source and optimization opportunities, with every figure linking to the matching filtered issue list or tool.

- Add player sync under Multiplayer → Player Sync: export a sanitized manifest of the active load order (no personal paths or raw settings) with a settings fingerprint hash, compare it against a partner's pasted manifest, and preview mismatches — partner-only mods, missing content, load-order changes and settings/game-version differences — then enable partner mods or apply the partner order in one click.

- Add a dependency graph under Diagnostics → Dependency graph: themed, resizable canvas view of dependencies, dependents and incompatibilities using the same resolver as sorting, drawn as a circular tech-tree wheel with tier bands and badges whose links route as clean non-crossing radial lines with rounded junctions that merge into shared lanes — overlapping siblings stack into a single crisp line (dependency backbone drawn bold), drag-to-pan and wheel/button zoom, focus on the current selection, name/ID search, ghost entries for missing dependencies and cycle detection; click any node for a detail popup (dependencies, dependents, incompatibilities, inspector link).

- Add subscription sync under Library → Subscription sync: compare Steam subscriptions with Workshop folders, group mismatches into pending downloads, missing files and unsubscribed leftovers with catalog names, and start all pending downloads in one click.

- Add a Workshop download manager under Library → Download manager: queue Workshop IDs, watch queued/downloading/failed/installed states with byte progress when available, retry failures selectively, and toggle high-priority downloads.

- Add a Steam Workshop browser under Library → Browse Workshop: search and paginate the Workshop, preview cards with tags, ratings and links, client-side sorting within the current page, installed/subscribed badges, and one-click subscribe.

- State plainly in duplicate diagnostics that RimWorld loads only one copy of a duplicated package ID without reporting which, instead of naming an assumed winner.

- Share a saved pack or draft as JSON. Preview missing local mods, dependencies and version differences, then save a reusable pack or a separate profile with optional settings.

- Add `install-rimwebsort.bat` to verify or install Node.js 22.12+, npm dependencies, production build, and optional Python/`todds` tools, and guard `start-rimwebsort.bat` when Node.js is missing.
- Save and switch playthrough profiles with a change preview, portable JSON and per-colony mod settings.
- Create snapshots with optional mod archives. Restore configuration with automatic recovery of the previous draft and settings.
- Compare frozen and Workshop files, archive or restore local versions and warn before launch when the loaded copy is uncertain.
- Review duplicate and missing installs across the draft and saved load orders, including mods with no freeze history. Run and bisect now recheck the selected order before launch.
- Reuse unchanged mod folders during automatic refresh. Manual scans still check nested files.

- Preview and freeze all active Workshop mods, estimate storage and keep dated copies when replacing a managed frozen version.

- Add optional startup updates from GitHub main for Windows Git installations, with a staged build and fast-forward checks.
- Add optional automatic library refresh after mod folder activity settles. Preserve draft edits and valid selections.
- Include compiled shared modules in Windows builds and release ZIPs.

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
