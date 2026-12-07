# WoW Private Server Hub

[![CI](https://github.com/DLinacre/firestorm-wow/actions/workflows/ci.yml/badge.svg)](https://github.com/DLinacre/firestorm-wow/actions/workflows/ci.yml)
[![Release](https://github.com/DLinacre/firestorm-wow/actions/workflows/release.yml/badge.svg)](https://github.com/DLinacre/firestorm-wow/actions/workflows/release.yml)
[![Latest release](https://img.shields.io/github/v/release/DLinacre/firestorm-wow)](https://github.com/DLinacre/firestorm-wow/releases/latest)

A free, open-source Windows desktop app for discovering, installing and juggling
**World of Warcraft private servers** — one tidy hub instead of ten browser tabs,
half-written forum posts and realmlists you typed by hand.

> **Unofficial community tool.** Not affiliated with, endorsed by, or connected to
> Blizzard Entertainment. World of Warcraft is a trademark of Blizzard Entertainment, Inc.
> The app never bundles, mirrors or redistributes any game files.

---

## Download

**➡ [Latest release: WoW-Private-Server-Hub-Setup.exe](https://github.com/DLinacre/firestorm-wow/releases/latest/download/WoW-Private-Server-Hub-Setup.exe)**

| File                                           | What it is                                          |
| ---------------------------------------------- | --------------------------------------------------- |
| `WoW-Private-Server-Hub-Setup.exe`             | One-click installer (recommended)                   |
| `WoW-Private-Server-Hub-<version>-win-x64.zip` | Portable version — unzip and run, nothing installed |
| `SHA256SUMS.txt`                               | SHA-256 checksums for everything above              |

All downloads live on this project's own
[GitHub Releases page](https://github.com/DLinacre/firestorm-wow/releases) — the app
itself only ever talks to the official websites listed in its server catalogue.

### Verify your download (recommended)

```powershell
Get-FileHash .\WoW-Private-Server-Hub-Setup.exe -Algorithm SHA256
```

Compare the result with the matching line in `SHA256SUMS.txt`.

### Why does Windows SmartScreen warn me?

SmartScreen shows _"Windows protected your PC"_ for apps that are **new or unsigned**.
Code-signing certificates cost money that this £0-budget project does not have, so
almost every fresh open-source release gets this warning — it does not mean the file
is malicious.

What you can do:

1. Click **More info** → **Run anyway** — only if you downloaded it from the link above.
2. Check the SHA-256 against `SHA256SUMS.txt`.
3. Inspect the source: the entire build is defined in
   [`.github/workflows/release.yml`](.github/workflows/release.yml) and the app is
   built from this repository's source tree.

The same applies to private-server launchers the app links to: they are unsigned too,
so antivirus tools may flag them. The Hub **never executes them for you** — it opens
the official page in your browser and lets you decide.

---

## Screenshots

![Server dashboard with live populations](docs/screenshots/dashboard.png)

![Server details with per-realm live statistics](docs/screenshots/server.png)

![Installed games library](docs/screenshots/library.png)

_(Captured automatically by CI from a real build — no mock-ups.)_

---

## What it does

### 📊 Dashboard of active servers

- Cards for every catalogue server: name, expansion(s), status, XP rates,
  PvP/PvE/RP, blizzlike classification, languages, description, website and
  install support.
- **Per-realm live populations** with the value, the _source URL_, the
  _fetch time_, and a classification badge — **Official source data**,
  **Independent source** or **Estimated figure**. Never Discord member counts,
  never owner estimates presented as verified, never a stale cached figure shown
  as live.
- When a project publishes no count: **“Player count unavailable”**.
  When the source cannot be reached: **“Live statistics temporarily
  unavailable”** with a retry button. A printed `0` from a legacy realm list is
  treated as _unavailable_, not as a population.
- Search, filter (expansion, ruleset, English-only, blizzlike, install support,
  online-now) and sort (most active, lowest XP rate, expansion, blizzlike,
  A–Z), plus a 1–4 server **comparison** screen.
- **Closed servers are never listed as operational** — Turtle WoW, Stormforge
  and Project Ascension appear only in a clearly-labelled “closed, do not
  install” reference table with links to the reporting articles.

### 🧙 Guided install wizard

Server → Realm → Folder → Client → Install → **Play**.

- Default folder `C:\Games\WoW Private Servers\` (changeable), disk-space check,
  and a preview of the exact folder that will be created.
- Client obtain step offers what the project _actually_ provides: direct
  download (ChromieCraft), official launcher, torrent/magnet page, written
  guide — or **import a folder you already have**, with client-version
  detection and a clear warning when the client does not match the server.
- Downloads are **resumable**, **cancellable**, SHA-256 verified when the
  operator publishes a checksum, and extracted with **zip-slip / symlink
  protection**.
- Every configuration change writes a `*.wsh-backup` first.

### 🎮 Multi-installation library

Each installation is fully independent — its own folder, its own realmlist:

**Play · Check files · Repair · Change realm · Open folder · Restore original
config · Details · Remove** (removal requires typing `DELETE`, and file deletion
is only possible inside the library folder).

### 🗂 Server catalogue as data

`servers.json` is validated with a strict schema (unknown fields rejected,
HTTPS-only, whitelisted statistics adapters). Optional updates are downloaded
from this repository over HTTPS and re-validated before use — **catalogue files
are never executed**. The parsers themselves ship with the app.

---

## Security & privacy

- **No telemetry, no accounts, no passwords.** The app never asks for your
  private-server or Blizzard credentials — logins happen in-game or in the
  project's own launcher.
- HTTPS-only networking, hostname validation, download allowlisting tied to the
  catalogue, SHA-256 verification, safe archive extraction, config backups,
  no admin elevation, deletion restricted to the library folder.
- Settings and the installation library are plain local JSON files in your
  app-data folder (there's a button to open it).

## Development

```bash
npm install
npm run dev        # renderer in a browser + dev API (catalogue + live stats)
npm test           # vitest: catalogue, stats, wizard, downloads, checksums, launch, repair
npm run lint && npm run format:check && npm run typecheck
npm run build      # renderer (vite) + main/preload (esbuild)
npm start          # run the built Electron app
npm run dist:win   # package NSIS installer + portable ZIP
```

CI runs lint/format/typecheck/tests/build on Linux and builds + packages the
Windows app on Windows runners; tagging `v*` publishes a GitHub Release with the
installer, portable ZIP, screenshots and `SHA256SUMS.txt`.

## Repository layout

```
catalogue/servers.json   # researched server catalogue (data only)
src/shared/              # types, catalogue validation, stats adapters, game-config, path safety
src/main/                # Electron main: IPC, downloads, library store, screenshots
src/renderer/            # React UI (dark-fantasy theme, original artwork)
src/dev/                 # dev-only HTTP API for browser development
tests/                   # vitest suites
.github/workflows/       # CI + release pipelines
```

## License

MIT — see [LICENSE](LICENSE). Use at your own risk; private servers are
unofficial projects and can disappear without notice (that's exactly why this
app marks closed servers so loudly).
