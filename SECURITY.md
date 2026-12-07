# Security policy

## Supported versions

Security fixes are applied to the latest released version of RealmDeck on `main`.
Please update to the newest release from
<https://github.com/DLinacre/firestorm-wow/releases/latest>.

## Reporting a vulnerability

If you find a security issue in RealmDeck (path traversal, unsafe extraction, IPC
validation gaps, anything that could damage user files or privacy):

- Open a **private** security advisory on GitHub:
  <https://github.com/DLinacre/firestorm-wow/security/advisories/new>
  (or email the maintainer via the address on the repository profile if advisories
  are unavailable).
- Please include: affected version, reproduction steps, impact, and any suggested fix.
- Do **not** open a public issue for exploitable vulnerabilities until a fix ships
  or you and the maintainer agree on disclosure timing.

## Security design summary

- Sandboxed renderer, context isolation, no Node integration in the renderer.
- All IPC goes through a typed, validated bridge (`src/main/ipc.ts`).
- HTTPS-only downloads with hostname validation and catalogue URL allowlists.
- SHA-256 verification; zip-slip / symlink-safe extraction.
- The PC scanner never executes discovered files and never follows reparse points.
- No telemetry, no password collection, no admin escalation.
- Configuration files are backed up before modification; metadata writes are atomic.
- Game files are never uploaded, mirrored or distributed by this project.

## Threat notes for users

- Private-server launchers are third-party software. RealmDeck opens official pages in
  your browser and never silently executes downloaded installers.
- Always verify release downloads against `SHA256SUMS.txt`.
