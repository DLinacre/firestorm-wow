/**
 * Development-only API middleware.
 *
 * When the renderer runs in a plain browser (`npm run dev`) there is no
 * Electron main process, so the catalogue and live statistics are served
 * from this dev server using the exact same shared code the desktop app
 * uses. Everything else reports `desktop-only` honestly — no fake data.
 *
 * This file is never part of a production bundle.
 */
import type { Plugin } from "vite";
import fs from "node:fs/promises";
import path from "node:path";
import { parseCatalogue } from "../shared/catalogue/validate";
import { StatsService } from "../shared/stats/service";
import type { Catalogue } from "../shared/types";

export function createDevApiPlugin(catalogueDir: string): Plugin {
  let cached: Catalogue | null = null;
  const stats = new StatsService();

  const loadCatalogue = async (): Promise<Catalogue> => {
    if (cached) return cached;
    const text = await fs.readFile(path.join(catalogueDir, "servers.json"), "utf8");
    cached = parseCatalogue(text);
    return cached;
  };

  return {
    name: "hub-dev-api",
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const url = req.url ?? "";
        if (!url.startsWith("/api/")) return next();

        const send = (status: number, body: unknown) => {
          res.statusCode = status;
          res.setHeader("content-type", "application/json");
          res.end(JSON.stringify(body));
        };

        try {
          if (req.method === "GET" && url.startsWith("/api/catalogue")) {
            const catalogue = await loadCatalogue();
            return send(200, { ok: true, value: catalogue });
          }

          if (req.method === "POST" && url.startsWith("/api/stats")) {
            let raw = "";
            for await (const chunk of req) raw += chunk;
            const body = raw ? (JSON.parse(raw) as { serverIds?: string[]; force?: boolean }) : {};
            const catalogue = await loadCatalogue();
            const result = await stats.refresh(catalogue, body.serverIds, body.force === true);
            return send(200, { ok: true, value: result });
          }

          // The remaining bridge methods need the desktop app.
          return send(200, {
            ok: false,
            code: "desktop-only",
            error: "This feature is only available in the desktop application.",
          });
        } catch (e) {
          return send(500, {
            ok: false,
            code: "io",
            error: e instanceof Error ? e.message : String(e),
          });
        }
      });
    },
  };
}
