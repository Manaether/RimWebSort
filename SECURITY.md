# Using RimWebSort safely

Start RimWebSort with **start-rimwebsort.bat** as a normal Windows user. The launcher opens the browser after the server binds to 127.0.0.1. Use the same browser profile for extra tabs. In an interactive terminal, press Enter to issue a fresh launch link. On Windows, if your browser does not open, type `copy` and press Enter in the terminal. This replaces the clipboard with a new private link. Paste it directly into your browser. A link expires after two minutes or one use. Keep the link and browser storage private.

Close the server when finished. Do not forward the port, publish the development server or expose either service through a reverse proxy. Browser extensions with access to the page and processes running as your user are trusted. A local session does not isolate a malicious program already running on your computer.

## Before installing GitHub mods and multiplayer fixes

**Local Mods** and **Multiplayer → Compat Fixes** keep separate source lists. Both apply the same
repository trust choices. For private access, only the repository and branch pairs listed in
`data/github-cli-sources.json` use the signed-in GitHub CLI. Listing a source does not mark it trusted.
Keep tokens out of settings, URLs and the allowlist. Catalogs in `data/local-mod-commits.json`
and `data/mpcompat-commits.json` can retain private metadata after source removal.

1. Open **Settings & paths → Security**. The built-in source is `Manaether/ColonyTogether-MPCompat` on `main`. Other sources start unverified. Trust and block choices apply to the entire repository. Blocking prevents future catalog and installation requests. It leaves installed files alone.
2. Check the owner, branch, revision and destination in the install review. Expand the files to compare SHA-256 hashes with an independently obtained list. Every DLL can run code. A classification or matching digest does not establish safety or author identity.
3. Approve only the files you intend to install. Approval lasts five minutes. Each mod is rechecked separately, so a batch can partially succeed. The installer saves replaced folders in `data/mpcompat-backups` for both catalogs.

## Checking DLL changes

Open **Settings & paths → Security → Full scan**. Review the list before accepting a baseline. Acceptance rehashes the library. Later quick scans reuse file metadata. Use a full scan for a fresh comparison.

**Copy hashes** copies a sorted list of SHA-256 values without paths. Another player can use **Compare clipboard** after scanning. Both scans include all DLLs in local and Workshop folders, even inactive mods and unused game versions. Matching hashes do not verify load order, settings or other assets. Compare the multiplayer manifest separately.

## Recovery and privacy

- Close RimWorld and RimWebSort before restoring folders. Move a conflicting installation aside. Copy the original folder from `data/removed-mods/<recovery folder>/` or `data/mpcompat-backups/` into the original mod root using its original name. Rescan. Workshop subscriptions are managed separately by Steam.
- Use the existing backup controls for ModsConfig.xml. Keep configuration and host backups private. Recovery copies consume disk space until you remove them.
- Security history stores event names and times under `data/security.json`. The limit is 150 events. Entries expire on access after 7, 30 or 90 days. Clearing history preserves repository choices. The separate DLL cache and baseline contain relative filenames. Do not share the data folder.
- Inspect exported settings and notes before sharing. Common path and credential checks cannot recognize every private value.
- Use the official Git checkout for updates. Startup auto-update is optional and follows the official main branch. For manual review, leave it off. A portable release includes a SHA-256 checksum. On supported public releases, verify provenance with `gh attestation verify <archive.zip> --repo Manaether/RimWebSort`.

Report suspected security problems privately to the maintainer. Include the version and a minimal reproduction with dummy data. Omit launch links, session values, credentials, personal paths, account details and private game files.

See the [threat model](docs/security/threat-model.md) and [verification guide](docs/security/testing.md).
