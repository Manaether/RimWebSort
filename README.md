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
npm.cmd ci --ignore-scripts
npm.cmd run build
npm.cmd start
```

The launcher opens the browser after the local server starts. Press Enter in the terminal for a new tab. If the Windows browser does not open, type `copy` and press Enter to copy a private link, then paste it into your browser. If you have an older server running, close it before starting the updated launcher.

Open **Settings & paths → Security** to manage repository trust, review local activity or compare DLL hashes with another player. See [Using RimWebSort safely](SECURITY.md) for recovery steps and privacy limits.

## Updating RimWebSort

For a Git installation, enable **Settings & paths → Update RimWebSort on
startup** and save. On the next launch, `start-rimwebsort.bat` checks the
latest commit on the official GitHub `main` branch, including changes between
tagged releases. To update once with the app closed, run `npm.cmd run update:app`.
Direct `npm.cmd start` and development sessions skip automatic updates.
The batch launcher and `npm.cmd start` both check the local production build
and rebuild changed sources after a manual Git pull. Older launchers can keep
serving the previous build. In that case, close the running server and old tabs,
run `npm.cmd run build` in the repository folder, then run `npm.cmd start`.
Use the new tab opened by the launcher.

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

## Installing mods from GitHub

Open **Local Mods → Sources** and enter a GitHub repository, branch and optional label.
Put the preferred source first when several repositories contain the same package ID.
**Multiplayer → Compat Fixes** uses the same controls with its own sources and recommendations.
Removing a source leaves installed files and your active list in place.

A local repository can contain `About/About.xml` at its root or one mod per top-level folder.
For a root mod the destination folder takes the repository name. Include compiled assemblies
in the repository. RimWebSort downloads supported runtime files directly from the selected
commit and does not compile source projects or unpack release archives.

Use **Install** to add files or expand a row for **Install & enable**. Review the destination,
commit and files before confirming. Save the active list to apply draft changes in RimWorld.
**Untracked** means the mod matches a GitHub destination but lacks a matching installation
record. **Local copy** means the folder has no matching source in this view. For MPCompat
repositories, open **Multiplayer → Compat Fixes**.

### Checking multiplayer builds

Open **Multiplayer → Compat Fixes**. The build column compares the installed fix against
the repository's test records. For a missing fix it checks the offered version against your
game and installed targets. **Install status** separately tracks GitHub updates.

| Build status | What to check |
| --- | --- |
| Verified | The recorded files match a passing test. Expand the row to see offline and live results separately. |
| Untested update | The target version, target files or game build changed. Try a disposable multiplayer session. |
| Multiplayer changed | Check the ColonyTogether version, API and any recorded native integration DLLs. |
| Incompatible | A recorded test failed for this exact combination. Check the history for a newer fix. |
| Unknown | Evidence is missing, testing is pending, or the selected build cannot be identified reliably. |

After a Workshop update, rescan the library. Compat Fixes reassesses the scanned mods when
visible or next opened, even when the GitHub catalog is cached. Use **Refresh from GitHub**
to fetch new test records. **Needs review** filters unverified builds. **Revalidation report**
downloads all such rows as JSON with version labels, fingerprints and reasons. These checks
never toggle mods or change Workshop subscriptions.

The [MPCompat matrix](https://github.com/Manaether/ColonyTogether-MPCompat#tested-builds)
lists the tracked builds. Mod authors can provide `testedAgainst` and `compatibilityHistory`
in [compat.json](https://github.com/Manaether/ColonyTogether-MPCompat/blob/main/tools/README.md).
RimWebSort compares SHA-256 fingerprints of the listed files without loading their code.
Version labels alone cannot detect a silent DLL replacement. Evidence is provided by each
repository and applies only to the behavior tested.

### Managing several local mods

Select rows in either table or use the header checkbox to select all visible rows. Changing
the search, status or source filter clears the selection. Each action shows its eligible count
and accepts up to 50 mods. Close RimWorld and the dedicated server before replacing files.

- **Install** downloads selected missing mods. The active list stays unchanged.
- **Enable** and **Disable** change the selected packages in the draft. Save to apply the draft in RimWorld.
- **Force resync** checks the latest revision of each selected repository and branch, including
  installed mods that already report the same version. Review the files and commit before
  confirming. The entire previous folder goes to `data/mpcompat-backups`. Local edits and
  extra files stay in that backup. The replacement contains the reviewed runtime files.
- **Delete local files** lists the exact folders before moving them to a recovery directory.
  Workshop copies and subscriptions stay untouched. Removing the last installed copy of an
  active mod also disables it in the draft when unlocked. Review and save the draft before
  launching. Expand **Backup locations** to see where the originals went.

To undo a removal, move the backed-up folder into the configured Local Mods directory and
rescan. To undo a replacement, first move the replacement outside Local Mods, then restore
the backed-up folder under its original name.

Public sources need no login. For private repositories, sign in with GitHub CLI on the machine
running RimWebSort. Create `data/github-cli-sources.json` with a JSON array such as
`["owner/repository@main"]`, then add the same source in the app. Branch names are case-sensitive.
This local file contains repository names only. Remove an entry to stop using GitHub CLI for it.
See [Security](SECURITY.md) for trust controls, cache locations and recovery.

## Checking conflicts and explaining load order

Open **Diagnostics → Conflict analyzer** to scan the active draft. This read-only scan compares XML definition type and name, texture paths across PNG and DDS files, DLL filenames and matching patch targets. Select a finding to see the mods in draft order and their relative file paths. Search by mod, filename or target. **Dismiss for this session** hides a reviewed finding until you restore it under **Dismissed** or reload the page.

Shared files may be intentional. The analyzer predicts a likely texture override when the order is clear. It cannot prove which DLL runs or whether conditional patches execute. Check **Scan limitations** for unavailable folders, ambiguous copies, skipped files and truncated results. Scans are bounded to 400,000 directory entries, 500,000 targets, 4 MiB per XML file, 256 MiB of XML data and 2,000 findings.

**Sort → Moves** shows old and new positions and what affected each move. Open **Rule sources** to search the ordering constraints, including built-in priorities, metadata, community rules and local overrides. More than one source can require the same order.

1. Expand an ordering cycle to see each step and its sources. **Locate mods in graph** highlights the participants. Orange arrows show the order required by the cycle. Dependency arrows point from a mod to its requirement.
2. Choose **Preview without rule** for an editable local rule. Review the recalculated order, remaining cycles and pin conflicts. **Undo**, **Restore all** and **Cancel** leave saved rules unchanged.
3. **Remove rules and apply order** saves the selected rule removals and updates the draft. Saving the draft to `ModsConfig.xml` remains a separate action. To undo the most recent rule change, reopen **Sort → Restore previous local rules** before reloading or editing rules again. Use the workspace Undo action separately for the draft order.

Select an active node in **Diagnostics → Dependency graph** to open its rules or scan for file conflicts involving that mod.

## Workshop

To share a load order, open **Lists & saves → Mod lists** on the sender’s PC. Export the active list as **ModsConfig XML** and copy the output. RimWebSort adds Workshop IDs and local markers as XML comments. The normal game configuration stays unchanged.

On the receiving PC, drop one `.xml` file (up to 4 MiB) onto the workspace or the Mod Lists window. You can also open **Lists & saves → Mod lists → Import XML** and choose **Import file** or paste the XML. Review the suggested name and contents, then click **Import** to save the list. Your active draft stays unchanged.

To get missing mods for a saved list, run Steam and click **Subscribe missing Workshop mods**. Review the links, matched IDs and skipped entries, then choose **Subscribe all**. Only items absent from the library and Steam subscriptions are requested. After Steam finishes downloading, choose **Rescan library**. Loading the list is a separate action.

Older XML and RimSort lists can resolve IDs from the local RimSort database and installed dependency metadata. When matches are missing or ambiguous, request a fresh XML export. Local mods and DLC need separate installation. After an interrupted batch, use **Check again** to refresh Steam subscriptions before retrying.

Open **Workshop** in the top bar. The three tabs share a download queue for the current browser session.

- **Browse** lets you search, sort the current page and view mods on Steam. **Add to queue** only stages an item. **Subscribe** changes your Steam subscriptions. Switching tabs preserves your search.
- **Subscriptions** compares subscriptions with Workshop folders. Review missing files and leftover folders, then start pending downloads if needed. **Re-check** refreshes the comparison.
- **Downloads** accepts Workshop IDs and shows queued items, progress, failures and completed installations. Click **Download** to start queued items. Retry one failure or all failures. High priority can suspend other Steam downloads.

Close the dialog to keep working. The top bar shows outstanding downloads and opens the queue directly. Progress checks continue while the app stays open. Reloading or closing the page clears the local queue. Steam may continue downloads it already accepted.

## Local usage and reliability

Open **Library → Dashboard → Local usage & reliability** and choose **Enable local metrics**. Collection starts then and is off by default. Each browser profile and app address keeps separate counters.

- **Tool opens and action attempts** counts visits to tools, the Player Sync tab, Run attempts and drag-and-drop actions. A canceled preview still counts as an open.
- **API requests** groups calls by operation and shows failures, average time and slowest time in milliseconds. Background checks and polling count here. A rejected request or a response with `ok: false` counts as a failure. Canceled requests are excluded.
- **Reset counts** starts a fresh measurement period. **Turn off & clear** deletes the counters and stops recording.

The browser stores only the start time and aggregate counters in local storage. RimWebSort sends no metrics anywhere. The counters omit mod names, paths, search terms, identifiers, payloads and error messages. They measure request time and cannot diagnose slow graph rendering or identify the cause of an error on their own.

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

### Measuring graph performance

With Vite running, open [the synthetic graph benchmark](http://127.0.0.1:5173/bench/graph.html) in a foreground tab at least 1400 × 960 pixels. It uses 960 generated mods and local artwork. The page reports median and 95th-percentile frame intervals in milliseconds for pan and zoom with labels, artwork and edges varied independently. Compare runs using the same build mode, browser, viewport and hardware.

### Project checks

```powershell
npm.cmd run dev
npm.cmd test
npm.cmd run typecheck
py -3 -B server/scripts/test_steamworks_ugc.py
```

Development runs Vite on port 5173 and the API on 4174, even after a production
build. Production serves both on 4173. Starting the compiled server directly
with Node bypasses the build check.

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
