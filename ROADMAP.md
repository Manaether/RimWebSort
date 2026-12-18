# RimWebSort roadmap

This is the implementation backlog for the next development cycles. The 44 numbered items retain their original IDs. Check each item once its acceptance criteria pass. The four combined workflows below reuse those items.

## Resume after reset

Copy this prompt into the next session.

> Read AGENTS.md, PROGRESS.md and ROADMAP.md, then check the current branch and working tree. Use $swarm-implement (Codex) or /swarm + swarm-implement (Antigravity) to start the first unfinished milestone, with up to three agents plus the lead and non-overlapping file ownership. Follow the first assignment below, verify acceptance checks with temporary mod libraries and mocked Steam operations, then update ROADMAP.md, PROGRESS.md and CHANGELOG.md. Leave installed mods, saves and subscriptions untouched.

**Starting point** — The app already supports bidirectional dragging, undo/redo, saved lists, save imports, dependency diagnostics, sorting, individual Workshop freezing, Steam subscriptions, log analysis, bisecting and reversible todds conversion. Each task describes the remaining improvement.

**Priorities** — P1 is highest. P2 covers list management, P3 Steam integration, P4 performance and textures, and P5 advanced diagnostics. Milestones determine delivery order, so a small P2 task can ship before a complex P1 task. Effort estimates are relative and use S for small, M for medium and L for large.

**Top 10 in recommended order** — 01 smart dependencies, 03 snapshots, 02 updates, advanced search, 17 context menus, 04 launch validation, 09 groups, 27 texture presets, 36 live logs and 05 conflict analysis.

## Delivery plan

| Milestone | Outcome | Backlog items |
| --- | --- | --- |
| M1 · Everyday usability | Edit large lists faster and launch the intended configuration | 04, 09–11, 15, 17–18, advanced search |
| M2 · Reliability | Track changes and recover an existing colony | 01–03, 06, 08, 12–14, 16, 26, versioned freezing |
| M3 · Performance | Reduce scan work and manage texture costs | 27–35, texture comparison |
| M4 · Advanced tools | Browse the Workshop, investigate conflicts and troubleshoot launches | 05, 07, 19–25, 36–44, sorting improvements |

### First Swarm assignment

Start with four independent changes in M1. Agree on component props and shared types before editing. The lead integrates changes to shared files so two agents do not overwrite each other.

| Owner | First task | Primary files |
| --- | --- | --- |
| Lead | 04 · Launch validation, shared contracts, integration and final checks | `client/src/App.tsx`, `client/src/api.ts`, `shared/`, launch dialog |
| Agent 1 | Advanced search parser, filter integration and query tests | `client/src/components/FilterBar.tsx`, `client/src/hooks/useModManager.ts`, search utilities |
| Agent 2 | 10 · Active selection reordering and undo tests | `client/src/components/DualModWorkspace.tsx`, `client/src/utils/modDrop.ts`, `client/src/hooks/useLoadOrder.ts` |
| Agent 3 | 17 · Row context menu, keyboard controls and action tests | `client/src/components/ModRow.tsx`, `client/src/components/ModListPane.tsx`, new menu component |

Once integrated, continue with favorites, groups, locks and bulk actions. Reassign work at each milestone. For later milestones, split work by client UI, server services and engine, with the lead coordinating contracts and verification.

## P1 · High-value features

- [x] **01 · Smart dependency manager (M)** — Preview missing and inactive dependencies recursively before activation. Offer to enable installed requirements and subscribe to missing ones. On deactivation, suggest orphaned dependencies while protecting shared requirements and manually enabled mods. Apply accepted changes as one undoable edit.
- [x] **02 · Mod update tracker (M)** — Compare local and Workshop metadata against the previous scan and last launch. Show installation, update and removal dates where known. Distinguish upstream updates from local edits and generated DDS files.
- [ ] **03 · Snapshots and rollback (L)** — Capture the ordered list, game version, mod identifiers, settings, rules and available version metadata. Offer optional file copies with a size estimate. Preview restoration, back up the current state and report which versions cannot be recovered.
- [x] **04 · Pre-launch validation (S)** — Check the current draft for unsaved edits, missing dependencies, incompatibilities and critical errors before Run. Offer Save and launch, Launch saved configuration, Review issues or Cancel. A failed save must stop the launch. Preserve the bisect test workflow.
- [ ] **05 · Conflict analyzer (L)** — Detect overlapping XML definitions, texture paths, assembly names and patch targets. Show the involved mods, files and likely load-order winner. Distinguish intentional overrides from likely errors, with evidence and dismissible warnings.
- [ ] **06 · Automatic library refresh (M)** — Watch mod folders for additions, changes and removals. Wait for downloads to settle, combine repeated events and retain unsaved edits and valid selections. Keep manual refresh available.
- [ ] **07 · Dependency graph (M)** — Explore direct and transitive dependencies, reverse dependencies, missing requirements, incompatibilities and cycles. Filter by selected mod and open any node in the inspector. Use the same dependency resolver as sorting.
- [x] **08 · Save compatibility checker (M)** — Compare a save's ordered mod IDs with the draft and installed library. Show matching, added, removed, reordered and missing mods. Offer restore order, find missing mods and compare without editing the save. Flag unknown versions explicitly.

## P2 · Mod list management

- [x] **09 · Collapsible groups (M)** — Store named groups per profile using stable mod IDs. Preserve membership and collapsed state when sorting, filtering, saving or switching profiles.
- [x] **10 · Multi-row reordering (S)** — Drag a selected active row to move the visible selection together in load order. Test noncontiguous selections, filtered lists, both directions, cancellation and one-step undo.
- [x] **11 · Pinned and locked mods (M)** — Allow separate protection against movement, deactivation and deletion. Enforce it in drag, keyboard, bulk and sort operations. Explain conflicts with mandatory ordering rules.
- [x] **12 · Reusable mod packs (M)** — Save a named subset such as Medieval or Vanilla Expanded. Preview enabling or removing the pack, including dependencies and membership shared with other packs.
- [ ] **13 · Playthrough profiles (L)** — Isolate load orders, sorting rules, mod settings and configuration files per colony. Preview profile switches and support portable import/export without machine-specific paths.
- [x] **14 · Advanced list comparison (M)** — Extend the current membership diff to show reordered, updated and replaced mods. Compare profiles, snapshots and drafts. Allow selective merging and distinguish unrecorded versions from confirmed matches.
- [x] **15 · Favorites (S)** — Star a mod from its row or inspector. Persist favorites across rescans and add a favorites filter.
- [x] **16 · Automatic categorization (M)** — Suggest editable tags using metadata, dependencies, assemblies and descriptions. Allow review before applying and preserve manual tags.
- [x] **17 · Row context menu (S)** — Offer activation, deactivation, inspection, freezing, tagging, folder access, Steam actions and deletion where applicable. Support keyboard navigation and reuse dependency and deletion confirmations.
- [x] **18 · Bulk operations (M)** — Apply tags, colors, freezing and texture actions to a visible selection. Preview the exact targets, skip ineligible copies, show progress and report individual failures.

### Advanced search · M1 · High priority

- [x] **Query parser (M)** — Support quoted values, combined conditions and negation. Preserve free-text search and show useful feedback for invalid operators.
- [x] **Saved searches (S)** — Save, rename and delete queries as dynamic collections. Show active filters and provide a clear-all action.
- [ ] **Extended filters (M)** — Add filters that rely on later features as those data sources become available. Treat missing data as unknown.

| Example | Meaning |
| --- | --- |
| `author:oskar source:workshop` | Workshop mods from a matching author |
| `size:>100MB updated:<7d` | Large mods changed in the last week |
| `has:dll has:patches` | Mods with both assemblies and XML patches |
| `depends:harmony` | Mods requiring Harmony |
| `requiredby:>10` | Mods with more than ten dependents |
| `status:outdated -tag:medieval` | Outdated mods excluding a tag |
| `texture:unoptimized` | Mods with eligible PNGs lacking DDS files |
| `is:orphan` | Potentially unused dependencies identified by 01 |

### Versioned freezing · M2 · High priority

- [ ] **Version history (M)** — Keep dated frozen copies, offer Freeze all active Workshop mods, estimate storage first and avoid overwriting earlier copies.
- [ ] **Copy management (M)** — Compare frozen and Workshop copies, show updates and disk usage, select a preferred copy and restore an earlier version. Verify which copy the game will use before launch.

## P3 · Steam integration

- [ ] **19 · Workshop browser (L)** — Search, filter, preview and subscribe from RimWebSort. Show installed and subscribed state with a link to the original page.
- [ ] **20 · Collection import (M)** — Accept a Steam collection URL, preview its contents, deduplicate IDs and subscribe only to selected missing items.
- [ ] **21 · Download manager (M)** — Separate subscription confirmation from installation completion. Track queued, downloading, failed and installed items. Show progress when available and retry failures selectively.
- [ ] **22 · SteamCMD support (L)** — Add an optional download and update backend with setup checks, progress, failure reporting and a separate install location.
- [ ] **23 · Workshop metadata (M)** — Cache available ratings, subscriber counts, update dates, file sizes and changelogs. Display data age and handle unavailable entries.
- [ ] **24 · Alternative mod finder (M)** — Extend replacement hints with maintained forks and compatible alternatives. Explain matches, preview dependency changes and require confirmation before replacing anything.
- [ ] **25 · Subscription synchronization (M)** — Compare Steam subscriptions with installed Workshop folders. Separate pending downloads, unsubscribed leftovers and missing files. Preview reconciliation.
- [ ] **26 · Independent database updates (M)** — Fetch community rules, Steam metadata and replacement databases without requiring RimSort. Validate downloads, show freshness and retain a working offline copy.

## P4 · Performance and textures

- [ ] **27 · Texture presets (S)** — Add Quality, Balanced, Performance and Custom presets. Show the effective encoder settings and keep the current todds settings available.
- [ ] **28 · Downscaling (S)** — Offer optional 512, 1024, 2048 and 4096 pixel limits. Preserve aspect ratio, avoid upscaling and leave source PNGs intact.
- [ ] **29 · VRAM estimates (M)** — Estimate memory by dimensions, block format and mip levels. Show per-mod and selection totals with assumptions. Keep disk usage separate.
- [ ] **30 · Automatic texture optimization (M)** — Offer opt-in prompts for new or changed PNGs after updates. Respect exclusions and avoid triggering another conversion from generated files. Depends on 06 and 31.
- [ ] **31 · Stale DDS detection (M)** — Record source fingerprints and encoder settings alongside output hashes. Identify modified PNGs and missing outputs. Rebuild only selected, unchanged app-generated files and protect author-provided DDS files.
- [ ] **32 · GPU conversion (M)** — Add an optional Microsoft Texconv backend on Windows. Check availability and supported formats, retain todds as a fallback and compare output quality and timing.
- [ ] **33 · Storage analyzer (M)** — Break down space by mod, textures, assemblies, duplicate content, frozen versions and generated DDS files. Avoid double-counting overlapping categories.
- [ ] **34 · Incremental scans (M)** — Cache parsed metadata and file inventories. Invalidate affected entries after file, path, game version or parser changes. Benchmark cold and warm scans against the same large fixture.
- [ ] **35 · Performance indicators (M)** — Highlight unusually large textures, assembly counts and other measurable costs. Explain thresholds and avoid inferring game FPS from file counts.

### Texture comparison · M3

- [ ] **Before and after preview (M)** — Compare the original and decoded output at matched zoom, including transparency, resolution, compression, disk size and estimated VRAM. Preview a representative sample before a large conversion.

## P5 · Debugging and troubleshooting

- [ ] **36 · Live Player.log (M)** — Follow new entries during play, handle log rotation and truncation, and provide pause, filters and a bounded history.
- [ ] **37 · Error fingerprints (M)** — Group recurring messages across launches while retaining raw snippets, first and last occurrence, counts and attributed mods.
- [ ] **38 · Changes since launch (M)** — Compare against the last launch marked successful. Correlate new errors with mod updates, installation, removal, configuration edits and load-order changes. Depends on 02 and 37.
- [ ] **39 · Advanced bisect (L)** — Track each test configuration, outcome and log fingerprint. Preserve dependencies, support inconclusive results, investigate mod pairs and restore the original configuration.
- [ ] **40 · Sorting explanations (M)** — Record the reason and source of every constraint. Explain each move using old and new positions, dependencies, About.xml, community rules, local overrides and tie-breakers.
- [ ] **41 · Interactive cycle resolution (M)** — Show the exact loop and the source of each edge. Preview disabling an editable rule, rerun the sort and allow undo. Depends on 40.
- [ ] **42 · Assembly analyzer (L)** — Inspect DLL metadata, versions, references and duplicate libraries without loading or executing mod code.
- [ ] **43 · Diagnostic report export (S)** — Export selected errors, game version, ordered mod IDs, rules and recent changes. Redact personal paths and identifiers by default and preview the report.
- [ ] **44 · Known issues database (L)** — Store version-scoped incompatibilities, fixes and workarounds with sources, review dates and local dismissals. Reuse the update mechanism from 26.

### Sorting improvements · M4

- [ ] **Rule priority and cleanup (M)** — Explain precedence, contradictory rules and redundant custom constraints. Preview suggested corrections without silently changing user rules.
- [ ] **Partial sorting (M)** — Sort selected mods while respecting locked positions and constraints from unselected mods. Report unsatisfiable constraints. Depends on 11 and 40.
- [ ] **Health comparison (S)** — Show dependency, incompatibility and ordering changes before applying a sort. Link each new or resolved issue to the relevant mod.

## Combined workflows

These are end-to-end checks for features that span multiple milestones.

- [ ] **A · Troubleshooting assistant** — Given a previously working launch and new errors, show likely suspects with evidence and uncertainty. Offer comparison, bisect and rollback. Uses 02, 03 and 36–39.
- [ ] **B · Mod relationship explorer** — Starting from a selected mod, navigate shared frameworks, dependent mods and conflicts. Open the inspector or the rule responsible for a cycle. Uses 01, 05, 07, 40 and 41.
- [ ] **C · Playthrough protection** — Mark a known-working configuration, detect Workshop changes, warn before removing content used by a save and restore backed-up versions where available. Uses 02–04, 08, 11, 13 and versioned freezing.
- [ ] **D · Smart cleanup** — Preview duplicate installs, orphaned dependencies, obsolete patches, generated textures, unused frozen copies, broken folders and inactive mods unused by saved profiles. Show references, estimated recoverable space and exact targets. Require explicit confirmation and report skipped items. Uses 01, 13, 25, 31 and 33.

## Verification and handoff

For each completed task, add regression coverage and test the user-visible workflow. Keep changes to mod files reversible where possible. Use disposable fixtures for destructive operations and mocked Steam responses for account actions.

```powershell
npm.cmd run typecheck
npm.cmd test
npm.cmd run build
py -3 -B server/scripts/test_steamworks_ugc.py
```

Record skipped checks, especially the optional real todds integration test. Update the checkboxes, note open decisions and leave a short handoff for the next session.

### Current handoff

- **Completed** — Milestone M1 (all numbered items `04`, `09`, `10`, `11`, `15`, `17`, `18`, `Query parser`, `Saved searches`) and M2 Waves 1–2 (`01`, `02`, `08`, `12`, `14`, `16`, live `is:favorite|locked|pinned|orphan` search), plus the ColonyTogether (`3825809806`) Compatibility & Network Evidence Analyzer and flexible game log resolution.
- **Next** — Finish Milestone M2 (Reliability): `06 · Automatic library refresh`, `13 · Playthrough profiles`, and `Versioned freezing` (`03 · Snapshots` and `26 · Independent database updates` remain gated on open product decisions).
- **Open decisions** — Snapshot retention and storage limits, remote database sources, and the opt-in policy for automatic actions. These do not block the first assignment.

## Reference material

- [RimSort feature overview](https://rimsort.github.io/RimSort/) and [RimSort's todds integration](https://github.com/RimSort/RimSort/blob/main/app/utils/todds/wrapper.py)
- Community requests for [persistent dividers](https://github.com/RimSort/RimSort/issues/2284), [categorization](https://github.com/RimSort/RimSort/issues/1854), [profile portability](https://github.com/RimSort/RimSort/issues/2054) and [list comparison](https://github.com/RimSort/RimSort/issues/1678)
- [Player discussion about rolling back mod list experiments](https://www.reddit.com/r/RimWorld/comments/1uyw0q3/rimpy_and_mod_management/)
