# Changelog

User-facing changes are recorded here. Entries in Unreleased move under a version heading when a release is prepared.

## Unreleased

- Synced lists now check installed Local Mods and Multiplayer files against their pinned Git commits. Review skips downloads for matching files and reuses recent commit indexes across reviews.

- [Synced lists](docs/synced-lists.md) lets players export a draft, follow a GitHub branch or pin a revision, and review Workshop and repository changes together. One sync installs the requested versions, flags Steam differences and loads the ordered draft. Existing mods and subscriptions stay in place. Saving to RimWorld remains a separate action.

- On Windows, **Multiplayer → Launch server** opens the dedicated server launcher included with the Steam Workshop version of RimWorld Multiplayer. Choose the save and start the server in that window. Your draft mod list stays unchanged.

- Drop a mod list XML file onto RimWebSort or choose **Mod lists → Import XML → Import file**. Review the XML and edit the suggested list name before saving.

- **Local Mods** now excludes multiplayer compatibility fixes from its list, counts and bulk actions. Manage them in **Multiplayer → Compat Fixes**.

- **Errors** and **Warnings** moved to the bottom right of every workspace. Select either count to see the matching diagnostics.

- On Windows, RimWebSort now hides the extra console windows for Git, tar and npm during app update checks, builds and restarts.

- **Multiplayer → Compat Fixes** now compares installed files against tested builds, separates offline checks from live results and keeps earlier version records. Use **Needs review** and export the JSON report after a Workshop update.

- Select multiple mods in **Local Mods** and **Multiplayer → Compat Fixes**. Install missing mods, force a fresh GitHub sync or move reviewed local folders to a backup. The tables also support sorting and selecting all visible results.

- Rescan and report refreshes now show a spinner, the action name and elapsed time. Slower saves, imports, Workshop requests and other actions show the same popup. Automatic library refreshes stay quiet.

- Subscribe to missing Workshop items from a saved or imported mod list. Shared XML exports carry Workshop IDs, and a preview separates already subscribed items and skipped mods.

- The Windows launcher and `npm.cmd start` now rebuild outdated production files after a manual Git pull.
- Fixed “Unexpected request origin” in Firefox during startup diagnostics, scans and other local actions.

- Manage GitHub repositories in **Local Mods** and **Multiplayer → Compat Fixes**. Each catalog has its own source priorities. Both support reviewed installs, updates and optional private access through GitHub CLI.

- Open a protected local browser session through the default browser. On Windows, type `copy` in the launcher to copy a private link if the browser fails to open. Settings now includes repository controls, security activity and optional DLL comparisons.
- Review compatibility fixes by GitHub commit and SHA-256 hash before installing. Removed mod folders and replaced fixes have separate recovery copies.
- Restrict unsafe file paths, XML content and previews. Check the reviewed application revision again before updating. Include archive checksums with new releases.

- Add an **Update** button in the top bar (and **Check for updates…** in Settings) to check `Manaether/RimWebSort` (`main`) on GitHub, preview incoming commits, stage and build the update cleanly, fast-forward the Git checkout, and automatically restart and reload RimWebSort when running in production mode.

- Replace the Multiplayer modal with a streamlined top-level **Multiplayer** workspace tab alongside **Mod List**: a single-row header with Multiplayer and Harmony pill toggles and 4 sections (**Compat Fixes**, **Host Settings**, **Player Sync**, **Diagnostics**). Configure multiple prioritized GitHub compat fix repositories directly inside **Compat Fixes → Sources** (default `Manaether/ColonyTogether-MPCompat`), with parallel per-repo caching, failure isolation, alternate-source provenance, runtime-only downloads/backups, and compact scannable rows. Edit `ColonyTogetherPrivate/host-settings.json` with toggle switches, ColonyTogether enum dropdowns, search, and a contextual unsaved-changes bar. Move **Copy Workshop IDs** into **Player Sync** and scope audit reload/role/timestamps inside **Diagnostics** (`Modpack Audit`, `Runtime Problems`, `Static Scan`, `Mod Settings Drift`).

- Scan active mods for overlapping XML definitions, texture paths, assembly filenames and patch targets under Diagnostics → Conflict analyzer. Review file evidence, dismiss findings for the session and locate participants in the graph.

- Inspect the reasons behind moves in Sort, filter constraints by source and preview resolving cycles by removing local rules. Apply reviewed changes explicitly and restore the previous local rules during the session. Ordering cycles have their own orange arrows in the dependency graph.

- Reuse the rendered dependency graph during pan and zoom. Refresh visible nodes as the camera moves beyond the buffered area, then redraw at the final scale.

- Load 22 tools on demand and keep Save available if a tool fails to load.

- Add opt-in usage and reliability metrics under Library → Dashboard. View tool opens, action attempts, request failures and timings in this browser. Reset or clear the counts at any time.

- Keep all active Workshop downloads under observation when starting a second batch. Show pending and failed requests separately and clear retry warnings after polling stops.

- Include local incompatibility rules in the dependency graph and show closed cycle paths.

- Show circular mod artwork on graph nodes once they are large enough, with fallback icons for missing previews. Reuse shared dependency paths in the overview and show directional links when hovering or selecting a mod.

- Limit dependency graph labels and icons to the viewport, with a small buffer while panning. Mouse-wheel zoom updates once per animation frame.

- Group related mods into branches across multi-row dependency bands. Hidden tiers collapse so the first visible tier moves to the center. Show all restores the full wheel. Drag to pan without selecting text, scroll mod details independently of graph zoom, and click the popup body to deselect.

- Harden Workshop downloads and subscriptions found in review: download and status-poll requests split automatically at the 100-ID server limit, queued items that never start stay queued instead of freezing as failed, overflow items from a bulk download stay queued (not falsely "downloading"), and the Workshop browser's subscription badges drop ids unsubscribed on Steam instead of only growing. The dashboard cycle count now comes from the dependency graph and clicking it opens the graph; the broken-folders row opens the diagnostics drawer on the broken-folders tab.

- Add Library → Dashboard with library health, pending updates, conflicts and storage. Distinguish active duplicates from duplicate installs across the library, show unavailable checks and flag missing launch history. Update counts open the matching time range and category. Find texture optimization under Storage.

- Add Multiplayer → Player Sync, available even without ColonyTogether logs. Export the saved load order with a settings fingerprint and compare a partner’s manifest against the draft. Separate missing mods from those ready to enable, compare supported game versions and refresh failed manifest requests manually. Editing the input clears the previous preview.

- Add a dependency graph under Diagnostics → Dependency graph: themed, resizable canvas view of dependencies, dependents and incompatibilities using the same resolver as sorting, drawn as a circular tech-tree wheel with tier bands and badges whose links route as clean non-crossing radial lines with rounded junctions that merge into shared lanes — overlapping siblings stack into a single crisp line (dependency backbone drawn bold), drag-to-pan and wheel/button zoom, focus on the current selection, name/ID search, ghost entries for missing dependencies and cycle detection; click any node for a detail popup (dependencies, dependents, incompatibilities, inspector link).

- Open Workshop from the top bar to browse mods, compare subscriptions and manage downloads. Queue items directly from search results. The shared queue tracks names, progress and retries across tabs and while the dialog is closed. Steam updates only count as installed after the current copy finishes downloading.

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
