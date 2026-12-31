# Versioned lists in RimWebSort

The author exports an ordered draft as a JSON file for GitHub. Players follow a repository, branch and file, with an optional full commit pin. One review covers the resolved list revision, Workshop changes and the files from every required Local Mods and Multiplayer source. Sync subscribes, downloads, installs, verifies the library, then updates the draft. The user decides separately whether to save it to RimWorld.

- [x] Test and implement the export format and GitHub reader. Reject invalid sources, paths, duplicates and ambiguous copies. Keep local paths out of the document.
- [x] Test Steam with a simulated account. Request only required subscriptions and downloads. Report differences from the author's build without blocking a current build.
- [x] Exercise the reviewed installer with pinned commits and disposable folders. Preserve configured sources, recheck content, back up replacements and never remove unrelated packages.
- [x] Test one review token and one cancellable job with per-phase progress, retry and an end-of-run rescan. Do not write ModsConfig or remove subscriptions on any path.
- [x] Test the Mod Lists dialog and progress view with simulated browser responses, then run typecheck, unit tests, production build and Steam helper tests.
