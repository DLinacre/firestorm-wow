# Changelog

All notable changes to RealmDeck are documented here.
Format: [Keep a Changelog](https://keepachangelog.com/). Versioning: semver.

## [2.0.0] - 2026-12-07

### Added

- **RealmDeck branding** — full identity (logo, emblem, ICO, SVG, favicon,
  hero banner, 1280×640 social preview) while preserving the existing Electron
  application ID (`com.dlinacre.wowprivatehub`) and the legacy user-data folder,
  so v1.x libraries, settings and config backups survive the upgrade.
- **Scan My PC** — quick/deep/selected-folder game discovery with cancellable
  progress, reparse-point-proof walking, drive-aware locations and honest
  detection tiers (EXACT / LIKELY / POSSIBLE / INCOMPATIBLE / UNKNOWN VERSION /
  INCOMPLETE) backed by a client fingerprint (exe digest, build info, data layout).
- **Shared Game Library** — registered physical clients with verification,
  protected-original flag, profile linkage and honest storage-saving figures.
- **Single-launch lock** — per-client lock file with stale-pid detection so two
  profiles can never reconfigure the same installation concurrently.
- **Storage Manager** — real drive enumeration (statfs + Windows volume info),
  usage bars, installation space calculator (separate download/destination drive
  accounting), drive recommendation.
- **Download cache & cleanup preview** — classified candidates (partial
  downloads, temp extraction folders, expired logs) with a per-file preview;
  deletions structurally restricted to RealmDeck's data folder.
- **Maintenance Centre** — structural health checks with severity statuses
  (Healthy / Needs attention / Repair recommended / Manual action required /
  Unsupported) and a copyable report.
- **Downloads screen** — live speed/ETA/phase progress and session history.
- **Dashboard revamp** — welcome hero, quick scan/install actions, installed &
  favourite counts, recently played, favourites filter, per-server favourite star.
- **Grouped navigation** with Lucide icons: Play, Games, System, Discover, Help.
- Catalogue verification dates (`verifiedOn`) displayed per server.

### Changed

- Product name is now **RealmDeck** ("Your World of Warcraft Realm Manager");
  installer artifact names unchanged for download-URL compatibility.
- README rewritten around the new brand with badges, hero art, FAQ and
  storage/shared-client guidance.
- Added SECURITY.md, CONTRIBUTING.md, issue templates and PR template.

### Fixed

- (carried from 1.0.0) electron-builder CI auto-publish disabled explicitly
  with `--publish never`; releases are created by `gh release create`.

## [1.0.0] - 2026-12-07

### Added

- First stable release: server dashboard with live populations (source +
  timestamp + official/independent classification), guided install wizard,
  multi-installation library with per-install config backups, JSON catalogue
  with safe validated remote updates, comparison screen, download manager with
  SHA-256 and safe extraction, 80 automated tests, CI + release automation,
  screenshots captured by CI.
