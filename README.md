# RimWebSort

A local web-based RimWorld mod manager built to replace RimSort.

## Requirements

Use Node.js 22.12 or newer and npm. Direct Workshop subscriptions also require
64-bit Python 3.10+, a running Steam client and a configured RimWorld installation
with steam_api64.dll.

## Quick Start

On Windows, run `install-rimwebsort.bat` once to check or install Node.js 22.12+ (via `winget`), install npm dependencies, build the app, and optionally set up Python/`todds`, then double-click `start-rimwebsort.bat`. Or open PowerShell in the folder containing the `RimWebSort` directory and run

```powershell
cd ./RimWebSort
npm.cmd install
npm.cmd run build
npm.cmd start
```

Then open http://127.0.0.1:4173 in your browser.

## Updating RimWebSort

For a Git installation, enable **Settings & paths → Update RimWebSort on
startup** and save. On the next launch, `start-rimwebsort.bat` checks the
latest commit on the official GitHub `main` branch, including changes between
tagged releases. To update once with the app closed, run `npm.cmd run update:app`.
Direct `npm.cmd start` and development sessions skip automatic updates.

The updater requires Git, Windows tar, and a clean `main` checkout with
`Manaether/RimWebSort` as `origin`. It builds the new revision under
`data/.rimwebsort-update/` before switching builds and only fast-forwards
the branch. Allow space for a second copy of the build and dependencies.
If GitHub is offline, the checkout has local changes, or the build fails,
the launcher keeps the current installation. ZIP installations update manually.

## Automatic library refresh

Enable **Settings & paths → Rescan automatically when mod files change** to
watch local mods, Workshop content and the game's Data folder while the app
is open. The library refreshes after three seconds without changes. Your draft,
undo history and still-visible selections stay in place. **Rescan** is always
available for a manual refresh. Automatic scans reuse unchanged mod folders.
Manual scans check nested files again, including changes missed by the watcher.

## Managing mods

Use **Library** for updates, frozen copies, auto-tagging and textures. **Lists & saves** holds
profiles, snapshots, mod lists, packs and game saves. Open **Diagnostics** for issues, game logs,
multiplayer analysis and bisecting.

Sort inactive mods from the **Inactive** heading. Use **Sort** in **Active load
order** to preview a new order. The adjacent **…** menu holds sorting rules,
groups and reset options. Select rows to see bulk actions below the list.

Drag an inactive mod into Active Load Order. The line shows the insertion point.
Drop in the blank space below the list to append. To activate several mods at
once, Ctrl-click or Shift-click to select them, then drag one selected row.
Drag active rows within the load order to reorder them or into Inactive to
disable them. Dragging a selected row across panels moves the visible selection.
Use Ctrl+Z to undo the change.

## Portable modpacks

Open **Lists & saves → Mod packs** and use **Export draft** for the current
load order or **Export** on a saved pack. The JSON includes ordered package
IDs, available Workshop IDs, dependency and game version hints, and member
rules. Mod files, tags, personal notes and rule comments stay on your machine.
Settings are opt-in. Review the description and selected `Mod_*.xml` files
for private information before sharing. The size limit is 8 MiB.

Use **Import pack** to choose a trusted JSON file or paste its contents.
Check the preview for unavailable local mods, missing dependencies and
differences from your draft. Version hints cannot confirm exact mod builds.

- **Reusable pack** saves the ordered members. Use **Preview Enable** later to
  add installed members and choose dependencies.
- **Playthrough profile** requires RimWorld Core in the pack. It stages the
  imported order, member rules and any settings you select in a new profile.
  Other settings and local metadata carry over. Open **Playthrough profiles**
  to review and switch.

Neither import changes the active draft, installs mods or contacts Steam.

## Profiles and rollback

Open **Lists & saves → Playthrough profiles**. **Save copy** captures the
draft order, sorting rules, groups, notes, tags, protections and `Mod_*.xml`
settings from the configured RimWorld Config folder. **Update** replaces a
saved profile after confirmation. Profiles are saved manually. **Import**
creates a separate copy. Only import trusted JSON. Export checks for common
local paths, but review notes and settings before sharing.

Close RimWorld and choose **Preview switch** to see changes, including missing
mods and settings files that will be replaced or removed. Applying writes
`ModsConfig.xml` and the selected mod settings. It preserves game preferences,
local installation paths and the installed game's known expansions.

**Lists & saves → Snapshots & rollback** saves named checkpoints and shows
the automatic recovery point made before each switch or restore. Recovery
captures your outgoing draft and settings. The previous on-disk load order
also goes to the usual XML backups. If a preview is stale, review it again.

Optional file archives copy the primary installed non-official mod for each
active ID. Large mods can exceed the estimate. Version checks compare metadata
and may miss same-size edits. Restoring applies configuration only. To recover
archived files manually, open **Folder** and match the numbered `mods/`
directories to the preview. Profiles live in `data/profiles/` and snapshots in
`data/snapshots/`. There is no automatic snapshot cleanup.

## Frozen copies

Close RimWorld and open **Library → Frozen copies**. Select individual active
Workshop mods or **Select all active**. Review the extra space estimate before
choosing **Freeze selected**. The scan limits how many files it counts, so
large mods may need more space. The inspector and row menu also open a preview
for one Workshop mod.

RimWebSort copies each Workshop source into `Mods/RimWebSort-Frozen-<ID>`.
Freezing again moves the previous managed folder into
`Mods/.rimwebsort-frozen/<ID>/`. The history shows sizes recorded at freeze
time. Archives accumulate until removed manually. Older unmarked frozen mods
and unrelated local copies are protected from replacement.

Choose **Compare** in history to check file contents and disk usage against
Workshop. You can archive the current local version or restore an older one
without changing Steam files or subscriptions.

**Run** checks every package in the draft and the saved load order on disk,
including mods you have never frozen. Warnings indicate which order is affected.
Expand **Review installed folders** to see each source and path. Archived
versions are excluded. If several folders share an ID, verify the loaded
version in RimWorld. RimWebSort cannot tell which folder the game will choose.

If folder access fails or a mod link prevents inspection, launch pauses.
Resolve the access issue and select **Run** again. RimWebSort rechecks the
chosen order and installed copies before launch. This check compares folder
identities and frozen revisions. Use **Compare** to check file contents.

## Texture optimization (optional)

On Windows, run `npm.cmd run install:todds` from the project root once. It installs
[todds 0.4.1](https://github.com/todds-encoder/todds/releases/tag/0.4.1) in
`tools/todds/` after checking the archive against the project's pinned SHA-256.

Close RimWorld and open **Library → Optimize textures**. The scan lists PNGs under local and Workshop
`Textures` folders, including versioned folders. Active mods are preselected.
Use **Select visible** to replace the selection with the current search results,
then **Optimize** to generate DDS files alongside the originals. Existing DDS
files are skipped. The encoder uses BC1 for opaque images, BC7 for alpha,
vertical flipping, size alignment and mipmaps. This uses additional disk space.
Loading benefits depend on the game version and its DDS support.

You can close the dialog and reopen it to check progress. Keep the server running.
**Stop** cancels after the current encoding batch. **Remove generated DDS** checks
the hashes recorded in `data/textures/` and only removes unchanged generated files
with a corresponding PNG. Keep these records for cleanup. If a Workshop update
changes PNGs, remove the generated DDS files and optimize again.

## Development

```powershell
npm.cmd run dev
npm.cmd test
npm.cmd run typecheck
py -3 -B server/scripts/test_steamworks_ugc.py
```

Development runs Vite on port 5173 and the API on 4174, even after a production
build. Production serves both on 4173. Rebuild after changing source files.

- `shared/` contains the HTTP contracts, catalog constants and Steam links.
  Use `#shared` in both applications.
- `server/src/routes/` registers HTTP handlers by domain. Disk operations and
  catalog caching live in `services/`. The engine resolves rules and dependencies.
- `client/src/hooks/` owns editor state. The services coordinate API calls.
- Vitest covers client, server and shared modules. Python tests use simulated
  callbacks and do not require Steam.

## Contributing and resuming work

Read [AGENTS.md](AGENTS.md) for project architecture, safety rules, verification
commands and Swarm coordination. [ROADMAP.md](ROADMAP.md) contains prioritized
feature work; [PROGRESS.md](PROGRESS.md) is the short handoff for the next
session. Reusable project workflows are in .agents/skills: swarm-implement,
swarm-audit, swarm-review, swarm-test, swarm-release, swarm-research and
session-handoff. `AGENTS.md` and `.agents/skills/` support both Codex and
Antigravity when `RimWebSort` is opened as the workspace root. GitHub Actions
run checks on pull requests, build the app on main and prepare a Windows
release when a version tag is pushed.
