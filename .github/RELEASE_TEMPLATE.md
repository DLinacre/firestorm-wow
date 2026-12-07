## RealmDeck {{version}}

### Downloads

- **WoW-Private-Server-Hub-Setup.exe** — one-click installer (recommended)
- **WoW-Private-Server-Hub-{{version}}-win-x64.zip** — portable, no install needed
- **SHA256SUMS.txt** — verify your download

### Verify

```powershell
Get-FileHash .\WoW-Private-Server-Hub-Setup.exe -Algorithm SHA256
```

Compare with the matching line in `SHA256SUMS.txt`.

### SmartScreen

This build is open-source but unsigned (signing certificates are not free), so
SmartScreen may warn "unrecognized". Inspect `.github/workflows/release.yml`,
confirm the checksum, then **More info → Run anyway** if you trust the source.

### Highlights

<!-- filled by the release workflow from CHANGELOG.md -->

### Integrity

- Built by GitHub Actions from this repository's source at the tagged commit.
- The app never asks for passwords, never bundles game files, and sends no telemetry.
