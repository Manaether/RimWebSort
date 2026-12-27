# RimWebSort trust boundaries

RimWebSort runs under one desktop account. Its API can manage files, control downloads, invoke tools and launch RimWorld. A browser page from another origin should have no access to those privileges.

| Boundary | Controls | Remaining assumptions |
| --- | --- | --- |
| Browser to API | IPv4 loopback, exact host, origin and Fetch Metadata checks, a per-server session, JSON writes and bounded bodies | Same-origin scripts, extensions with page access and the local account are trusted |
| Launcher to browser | The browser opens after a successful bind. A one-use fragment is removed before exchange. Extra tabs use BroadcastChannel. | A compromised desktop or browser profile can disclose credentials |
| Mod content to UI | XML metadata limits, preview header and size checks, production CSP and authenticated fetches | A matching header does not guarantee a safe image decoder |
| Settings to filesystem | Dedicated roots, path component checks, link rejection in protected operations, backups and staged updates | A hostile local process racing file operations is outside the model |
| Repository to installed code | Explicit source policy, HTTPS, commit-pinned files, review expiry, SHA-256 comparison and per-folder replacement | An upstream maintainer can distribute harmful code. No independent DLL signature verification is implied |
| Library to other players | Optional manual hash comparison, no automatic upload | A hash list can reveal installed content by comparison with known files |
| Checkout to build | Official origin, clean main branch, staged builds, locked packages and rollback | Upstream application code and build scripts must be trusted |

A quick DLL scan is a change detector. Its cache uses file identity, size and timestamps. A full scan reads the DLL bytes. An accepted baseline only represents what the user approved locally. Scanning never loads the assemblies.

Development uses the Vite origin on port 5173 and its proxy to port 4174. Use the production launcher for ordinary mod management. The development server deliberately serves source code.
