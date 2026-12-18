# RimWebSort

A local web-based RimWorld mod manager built to replace RimSort.

## Requirements

Use Node.js 22.12 or newer and npm. Direct Workshop subscriptions also require
64-bit Python 3.10+, a running Steam client and a configured RimWorld installation
with steam_api64.dll.

## Quick Start

Double-click `start-rimwebsort.bat`, or open PowerShell in the folder containing the `RimWebSort` directory and run

```powershell
cd ./RimWebSort
npm.cmd install
npm.cmd run build
npm.cmd start
```

Then open http://127.0.0.1:4173 in your browser.

## Managing mods

Use **Library** for updates, auto-tagging and textures. **Lists & saves** holds
mod lists, packs and game saves. Open **Diagnostics** for issues, game logs,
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
