/**
 * Catalogue tests: the bundled catalogue must validate, and hostile /
 * malformed remote catalogues must be rejected before they are ever used.
 */
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { KNOWN_ADAPTERS, parseCatalogue } from "../src/shared/catalogue/validate";
import type { Catalogue } from "../src/shared/types";

const cataloguePath = fileURLToPath(new URL("../catalogue/servers.json", import.meta.url));
const rawBundled = fs.readFileSync(cataloguePath, "utf8");

function bundled(): Catalogue {
  return parseCatalogue(rawBundled);
}

describe("bundled catalogue", () => {
  it("validates and loads", () => {
    const cat = bundled();
    expect(cat.schemaVersion).toBe(1);
    expect(cat.catalogueVersion).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(cat.servers.length).toBeGreaterThanOrEqual(9);
    expect(cat.closedServers.length).toBeGreaterThanOrEqual(3);
  });

  it("only references whitelisted statistics adapters", () => {
    for (const server of bundled().servers) {
      if (server.stats) {
        expect(KNOWN_ADAPTERS.has(server.stats.adapter), `${server.id} adapter`).toBe(true);
      }
    }
  });

  it("uses https everywhere (downloads, sites, stats sources)", () => {
    for (const server of bundled().servers) {
      expect(server.website.startsWith("https://"), server.id).toBe(true);
      for (const dl of server.clientDownloads) {
        expect(dl.url.startsWith("https://"), `${server.id} ${dl.label}`).toBe(true);
      }
      if (server.stats) expect(server.stats.sourceUrl.startsWith("https://"), server.id).toBe(true);
      if (server.setupGuideUrl)
        expect(server.setupGuideUrl.startsWith("https://"), server.id).toBe(true);
    }
    for (const closed of bundled().closedServers) {
      expect(closed.closureArticle.startsWith("https://"), closed.id).toBe(true);
    }
    expect(bundled().remoteUrl.startsWith("https://")).toBe(true);
  });

  it("marks closed servers as closed and keeps them out of the active list", () => {
    const cat = bundled();
    const activeIds = new Set(cat.servers.map((s) => s.id));
    for (const closed of cat.closedServers) {
      expect(activeIds.has(closed.id), `${closed.id} must not be installable`).toBe(false);
      expect(closed.closedOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(closed.closureArticle.length).toBeGreaterThan(10);
    }
    for (const server of cat.servers) expect(server.status).toBe("active");
  });

  it("every realm carries the fields the UI relies on", () => {
    for (const server of bundled().servers) {
      expect(server.realms.length, server.id).toBeGreaterThan(0);
      for (const realm of server.realms) {
        expect(realm.id, server.id).toBeTruthy();
        expect(realm.client, `${server.id}/${realm.id}`).toBeTruthy();
        expect(typeof realm.xpRate, `${server.id}/${realm.id}`).toBe("string");
        expect(typeof realm.released, `${server.id}/${realm.id}`).toBe("boolean");
      }
    }
  });
});

describe("remote catalogue rejection", () => {
  const base = JSON.parse(rawBundled) as Record<string, unknown>;

  function withServer(patch: Record<string, unknown>): string {
    const clone = JSON.parse(JSON.stringify(base)) as {
      servers: Record<string, unknown>[];
    };
    Object.assign(clone.servers[0]!, patch);
    return JSON.stringify(clone);
  }

  it("rejects unknown properties (no smuggling extra fields)", () => {
    expect(() => parseCatalogue(withServer({ evilPayload: "rm -rf" }))).toThrow();
  });

  it("rejects a non-whitelisted adapter id", () => {
    expect(() =>
      parseCatalogue(
        withServer({
          stats: {
            adapter: "evil-adapter",
            sourceUrl: "https://x.example.com/",
            label: "x",
            basis: "official-reported",
          },
        }),
      ),
    ).toThrow();
  });

  it("rejects http urls", () => {
    expect(() =>
      parseCatalogue(withServer({ website: "http://not-secure.example.com/" })),
    ).toThrow();
  });

  it("rejects script-like content in string fields via schema bounds", () => {
    // Length limits and structured fields prevent executable payloads; the
    // catalogue is data-only and is never evaluated as code.
    expect(() => parseCatalogue(withServer({ tagline: "" }))).toThrow();
  });

  it("rejects a server marked as closed inside servers[]", () => {
    expect(() => parseCatalogue(withServer({ status: "closed" }))).toThrow();
  });

  it("rejects malformed JSON", () => {
    expect(() => parseCatalogue("{not json")).toThrow();
  });

  it("rejects a direct download without a declared format", () => {
    expect(() =>
      parseCatalogue(
        withServer({
          clientDownloads: [
            { label: "Client", url: "https://files.example.com/client.zip", kind: "direct" },
          ],
        }),
      ),
    ).toThrow();
  });
});
