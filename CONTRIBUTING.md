# Contributing to RealmDeck

Thanks for helping make RealmDeck better. This project runs on a £0 budget with
free/open-source tooling only.

## Ground rules

- **No fake data.** Never invent player counts, statuses, checksums or test results.
  If something is unavailable, say so ("Player count unavailable", "Not configured").
- **No game files.** Never add downloads, mirrors or redistributions of World of
  Warcraft game data.
- **No telemetry, no passwords.** Privacy is a feature of this product.
- **Tests must actually run.** Do not claim a test passes without running it.
- Keep the existing Electron + React + TypeScript architecture unless there is a
  demonstrated, compelling reason not to.

## Workflow

1. Fork and branch from `main`.
2. Make your change with tests where the logic is testable
   (`tests/*.test.ts`, vitest).
3. Run the full gate locally:

   ```bash
   npx prettier --write . && npx eslint . && npm run typecheck && npm test && npm run build
   ```

4. Open a pull request against `main`. CI must go green (Linux gate +
   Windows build/screenshots/package).
5. Squash-merge once reviewed.

## Where things live

| Area                   | Path                                       |
| ---------------------- | ------------------------------------------ |
| Catalogue data         | `catalogue/servers.json`                   |
| Stats adapters         | `src/shared/stats/`                        |
| Scanning / detection   | `src/shared/scan/` + `src/main/scanner.ts` |
| Shared clients / locks | `src/shared/clients/`                      |
| Storage / cleanup      | `src/shared/storage/`                      |
| IPC surface            | `src/main/ipc.ts` + `src/shared/types.ts`  |
| UI screens             | `src/renderer/screens/`                    |
| Website                | `web/`                                     |

## Catalogue changes

Server entries are schema-validated (ajv, unknown fields rejected). When you add or
update a server:

- cite the official source for every claim (rates, realms, closure news);
- set `verifiedOn` to the date you checked;
- never present owner estimates or Discord membership as concurrent players.

## Commit messages

Imperative, scoped: `scan: never follow junctions in deep scan`,
`stats: fix whitemane zero-count handling`.
