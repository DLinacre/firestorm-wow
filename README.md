<p align="center">
  <img src="assets/logo.svg" alt="RealmDeck logo" width="120" />
</p>

<h1 align="center">RealmDeck</h1>

<p align="center"><b>Your World of Warcraft Realm Manager</b></p>

<p align="center">
  Discover, install, manage and switch between World of Warcraft private servers
  from one beautifully designed application.
</p>

<p align="center">
  <a href="https://github.com/DLinacre/firestorm-wow/actions/workflows/ci.yml"><img src="https://github.com/DLinacre/firestorm-wow/actions/workflows/ci.yml/badge.svg" alt="CI" /></a>
  <a href="https://github.com/DLinacre/firestorm-wow/releases/latest"><img src="https://img.shields.io/github/v/release/DLinacre/firestorm-wow?label=release" alt="Latest release" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue" alt="MIT licence" /></a>
  <img src="https://img.shields.io/badge/platform-Windows%2010%2F11%20x64-2b6cb0" alt="Windows 10/11 x64" />
  <img src="https://img.shields.io/badge/telemetry-none-green" alt="No telemetry" />
</p>

<p align="center">
  <a href="#download"><b>⬇ Download for Windows</b></a>
  &nbsp;·&nbsp;
  <a href="web/">Website source</a>
  &nbsp;·&nbsp;
  <a href="#screenshots">Screenshots</a>
  &nbsp;·&nbsp;
  <a href="#frequently-asked-questions">FAQ</a>
</p>

![RealmDeck hero](assets/hero-banner.png)

> **Unofficial community tool.** Not affiliated with, endorsed by, or connected to
> Blizzard Entertainment. World of Warcraft is a trademark of Blizzard Entertainment, Inc.
> **RealmDeck never bundles, mirrors or redistributes any game files** — your game files stay
> on your PC and are never uploaded anywhere.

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

**Requirements:** Windows 10 or 11 (64-bit), ~300 MB free for the app, plus game files for
whatever you install (typically 15–25 GB per client — see [storage guidance](#storage-guidance)).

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
so antivirus tools may flag them. RealmDeck **never executes them for you** — it opens
the official page in your browser and lets you decide.

---

## Screenshots

|                                                  |                                                  |
| ------------------------------------------------ | ------------------------------------------------ |
| ![Dashboard](docs/screenshots/dashboard.png)     | ![Scan My PC](docs/screenshots/discover.png)     |
| ![Installed games](docs/screenshots/library.png) | ![Shared library](docs/screenshots/clients.png)  |
| ![Storage](docs/screenshots/storage.png)         | ![Maintenance](docs/screenshots/maintenance.png) |
| ![Server details](docs/screenshots/server.png)   | ![Compare](docs/screenshots/compare.png)         |

All screenshots are captured from the real application by CI
([`.github/workflows/screenshots.yml`](.github/workflows/screenshots.yml)) — no mock-ups,
no invented player counts.

---

## Features

### Smart game discovery — "Scan my PC"

RealmDeck finds your existing World of Warcraft clients automatically:

- **Quick scan** of well-known locations (Battle.net folders, `C:\Games`, `D:\Games`, …),
  **deep scan** and **selected-folder scan** when you want them; scans are always
  cancellable and never require administrator rights.
- A **client fingerprint** (executable digest, build info, data layout, locale inventory)
  decides what you actually have — never the folder name alone.
- Honest detection tiers: **EXACT MATCH · LIKELY MATCH · POSSIBLE MATCH · INCOMPATIBLE ·
  UNKNOWN VERSION · INCOMPLETE INSTALLATION**, each with the evidence used.
- Questionable folders are **never registered automatically** — you inspect the report first.
- Symlinks, junctions and reparse points are never followed, so scans cannot loop forever.

### Shared Game Library — one client, many servers

A verified 3.3.5a client can serve several compatible server profiles at once:

- Each **server profile** keeps its own realm, connection settings and config backups —
  switching servers applies the right realmlist transactionally (backup → apply → verify,
  with rollback on failure).
- A **single-launch lock** prevents two profiles from changing the same installation at the
  same time, and profile switching waits for the game process to exit.
- **Original installations are protected**: a Battle.net/official client can be registered
  as a protected original and is never modified without explicit confirmation.
- Estimated savings are shown honestly (≈ data size × extra profiles) — logical sharing,
  no filesystem tricks that could corrupt another server's files.

### Storage Manager

- Real drive inventory: letter, label, file system, total/used/free, usage bars —
  fixed and removable drives included, refreshed on demand.
- **Space calculator** before any download: archive size, extracted size, temp workspace,
  free space, expected remaining space — with separate accounting when downloads and
  installs land on different drives. Insufficient space blocks the install with the exact
  shortfall, and a better drive is recommended.
- **Cleanup preview**: partial downloads, abandoned temp folders, expired logs —
  you see every file and byte before confirming. Game installs, shared clients and your
  documents are structurally impossible to select.

### Smart download manager

- Resumable HTTPS downloads from **catalogue-allowlisted URLs only**, with cancel and retry.
- SHA-256 verification whenever the publisher publishes a checksum; otherwise a **locally
  calculated** hash is clearly labelled as such — never passed off as official.
- Speed, ETA and phase (download → verify → extract → copy) with progress bars.
- Session history of what actually ran — no phantom entries.

### Servers you can trust

- 9 researched active projects (Warmane, Firestorm, Whitemane, Sirus, WoW Circle,
  ChromieCraft, UltimoWoW, Tauri WoW, Epsilon WoW) + closed projects listed only as closed.
- Live populations **with source, fetch time and official/independent classification** —
  never Discord members, never owner estimates, never stale figures shown as live.
  When a count can't be fetched: _"Player count unavailable"_ / _"Live statistics
  temporarily unavailable"_.
- Search, expansion/ruleset/language/blizzlike filters, sorting, comparison screen,
  favourites and per-server verification dates.

### The rest

- **Guided install wizard** — server → realm → folder → client → configure → play.
- **Multi-installation library** — Play, Repair, Update, Open, Remove, Change realm,
  Check, Details; config backups with restore.
- **Maintenance centre** — structural health checks (paths, executables, client version,
  connection config, backups) with a copyable report. Structural checks only; RealmDeck
  never claims to have hash-verified files it only looked at.
- **Catalogue as data** — JSON validated with ajv; remote updates are data-only,
  never executable code, and the previous valid catalogue is kept if an update fails.

---

## Shared client explanation

Game **files** and server **profiles** are different things:

```
D:\Games\WoW335            ← one physical client (registered once, fingerprinted)
 ├── profile: Warmane / Lordaeron    → realmlist set at launch, then restored
 ├── profile: ChromieCraft           → its own backups, same game files
 └── profile: Sirus / Neverest       → locked while another profile is playing
```

Before launching, RealmDeck applies the correct profile settings under a lock, backs up
the original configuration the first time, and never leaves the previous server's
realmlist in place. When you want your original files back untouched, **Restore original
configuration** puts back exactly what was there before.

**Storage guidance:** sharing avoids N× duplicates of the same client. Independent copies
are only created when a server genuinely manages its own files (launcher-patched clients),
and RealmDeck says so and shows the extra cost before doing it.

---

## Security & privacy

- **No telemetry.** No analytics, no crash reporters, no tracking.
- **No passwords.** RealmDeck never asks for game or Battle.net credentials.
- **Local only.** Scans, library and storage data never leave your PC.
- **No game files redistributed.** Nothing is uploaded to GitHub, Vercel or anywhere else.
- HTTPS-only downloads, hostname/redirect validation, URL allowlists.
- SHA-256 verification; zip-slip and symlink-proof extraction.
- Atomic metadata writes; configuration backups before every change.
- Sandshboxed renderer, context isolation, strict IPC validation, no admin escalation.
- The scanner **never executes anything it finds** and never auto-launches unknown binaries.

Full details: [SECURITY.md](SECURITY.md).

---

## Development

```bash
npm ci              # install
npm run dev         # browser dev server (catalogue + live stats work; desktop features say "desktop-only")
npm test            # vitest — 130 tests
npm run lint        # eslint
npm run format:check# prettier
npm run typecheck   # tsc (renderer + node)
npm run build       # renderer + main → out/
npm start           # electron (needs a display)
npm run dist:win    # Windows installer + portable zip (electron-builder)
```

CI runs the full gate on Linux and builds + packages + captures screenshots on Windows
([`.github/workflows/ci.yml`](.github/workflows/ci.yml)).

### Repository layout

| Path                | Purpose                                                 |
| ------------------- | ------------------------------------------------------- |
| `catalogue/`        | Server catalogue (JSON, schema-validated)               |
| `src/shared/`       | Domain logic: scan, storage, clients, stats, gameconfig |
| `src/main/`         | Electron main: IPC, downloads, library, scanner, stores |
| `src/renderer/`     | React UI                                                |
| `tests/`            | Vitest suites (unit + filesystem integration)           |
| `web/`              | Public website (Astro, static)                          |
| `.github/workflows` | CI, release, screenshot automation                      |

---

## Frequently asked questions

**Does this include the game?**
No. RealmDeck never downloads, bundles or redistributes World of Warcraft game files.
It helps you obtain clients from official/server-published sources and manages what is
already on your PC.

**Do I need an existing WoW installation?**
No — the wizard can take you to the official client download for the server you pick.
But if you already have a compatible client, RealmDeck will find it and reuse it.

**How do I switch servers?**
Add a second profile (same client if compatible), click Play on it. RealmDeck applies that
server's connection settings under a lock; your other profiles and backups are untouched.

**Can it use an existing client?**
Yes — scan your PC, register the client, and compatible servers can share it.

**How much disk space do I need?**
The app itself is under 300 MB. Each game client is typically 15–25 GB. The Storage
screen shows exact numbers for your drives before you commit.

**Are my original game files safe?**
Yes. Official/Battle.net installs can be registered as protected originals and are never
modified without explicit confirmation; every configuration change is backed up first.

**Is RealmDeck free?**
Yes — MIT licensed, £0 budget, no paid services, no subscriptions.

---

## Contributing

Issues and pull requests are welcome — see [CONTRIBUTING.md](CONTRIBUTING.md) and the
[Security policy](SECURITY.md). Please read [CHANGELOG.md](CHANGELOG.md) for what has
shipped.

## License

[MIT](LICENSE) © DLinacre.

World of Warcraft is a trademark of Blizzard Entertainment, Inc. This project is an
unofficial community tool and is not affiliated with Blizzard.
