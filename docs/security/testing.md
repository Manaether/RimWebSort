# Security verification

Use a disposable source copy for the build if another instance is serving the current dist directory. Never point destructive tests at a real game, Workshop, configuration or save directory.

Run these commands from the repository root on Windows with Node.js 22.12 or newer, Chrome and Python 3.

```powershell
npm.cmd ci --ignore-scripts
npm.cmd run typecheck
npm.cmd run test:security
npm.cmd test
npm.cmd run build
npm.cmd run test:browser
py -3 -B server/scripts/test_steamworks_ugc.py
npm.cmd run audit:dependencies
git diff --check
```

The Chrome test starts an ephemeral loopback listener with a temporary library and fresh browser profiles. It checks launch fragment removal, refresh, a full scan, a second tab and rejection of an isolated browser profile. It blocks external page requests. The Steamworks tests simulate callbacks. The updater tests use temporary Git repositories. The install tests mock GitHub responses.

For the optional scan benchmark, set `$env:RWS_SCAN_BENCHMARK='1'` before the suite. The real texture conversion tests require a local todds installation and use generated fixtures.

For a release, verify the archive checksum with Get-FileHash, verify build provenance for public releases, then open a fresh portable installation with disposable data. CI publication and real Steam account changes require separate authorization.
