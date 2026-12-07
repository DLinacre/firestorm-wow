# RealmDeck website (`web/`)

Static promotional + documentation site for the RealmDeck desktop application.
Astro, no backend, no database, no paid services.

The Electron application itself is **not** deployed here — this directory only
contains the public information site.

## Local development

```bash
cd web
npm ci
npm run dev      # http://localhost:4321
npm run build    # static output in web/dist
npm run preview  # serve web/dist
```

The pages are static HTML; `/servers` reads `../catalogue/servers.json` at build
time, so public server information always comes from the same validated
catalogue the desktop app ships with.

## Vercel project settings (Root Directory `web`)

| Setting               | Value                     |
| --------------------- | ------------------------- |
| Git repository        | `DLinacre/firestorm-wow`  |
| Production branch     | `main`                    |
| Root Directory        | `web`                     |
| Framework preset      | Astro                     |
| Build command         | `npm run build` (default) |
| Output directory      | `dist` (default)          |
| Install command       | `npm ci` (default)        |
| Node version          | 22.x                      |
| Environment variables | none                      |

Once a deployment exists, replace the `site` value in `astro.config.mjs` with the
real production URL so canonical links are correct, then commit that change.

## Nothing private is published

Only files in this directory are deployed. No installation data, local paths,
server credentials or user libraries are ever part of the site build.
