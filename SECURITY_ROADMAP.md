# Security implementation checklist

This tracks the security work separately from the numbered product roadmap. Each entry describes a check that should remain true across releases.

| ID | Control | Verification |
| --- | --- | --- |
| SEC-01 | Loopback listener and strict port | Reject invalid ports and occupied ports |
| SEC-02 | Host and origin checks | Deny unrecognized hosts and cross-site calls |
| SEC-03 | One-use launch and session header | Reject replay and unauthenticated reads |
| SEC-04 | JSON and per-route size limits | Reject non-JSON writes and oversized bodies |
| SEC-05 | Local path validation | Reject links, reserved names and unsafe roots |
| SEC-06 | Recovery copies | Preserve removed and replaced folders |
| SEC-07 | External helpers | Check executable paths and avoid shell parsing of game arguments |
| SEC-08 | Source trust | Block repositories before fetch and keep policy local |
| SEC-09 | Revision and transfer limits | Resolve a commit and reject truncated trees and oversized responses |
| SEC-10 | Install review | Compare SHA-256 digests and destination state before replacing a folder |
| SEC-11 | DLL comparison | Require explicit baseline acceptance and compare hash lists offline |
| SEC-12 | XML controls | Bound metadata and reject declarations for external entities |
| SEC-13 | Browser controls | Enforce production CSP and authenticated image delivery |
| SEC-14 | Updater | Bind manual approvals to commits and recheck checkout before swap |
| SEC-15 | Dependencies | Install from the lockfile with scripts disabled and audit in CI |
| SEC-16 | Workflows | Pin actions and use weekly dependency checks |
| SEC-17 | Releases | Generate checksums and public build provenance on publication |
| SEC-18 | Privacy | Filter diagnostic errors and common secrets in shared content |
| SEC-19 | Activity | Bound history and provide retention and clear controls |
| SEC-20 | Regression checks | Run security tests and a clean Chrome session on disposable data |

## Verification outside the local suite

Check published artifacts and provenance on the next authorized release. Verify live Steam operations separately using an authorized test account. Publisher-signed manifests for third-party mods would require a separate trusted key distribution process. Current review uses locally computed hashes.
