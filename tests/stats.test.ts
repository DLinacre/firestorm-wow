/**
 * Statistics tests: adapters parse their official sources correctly, and
 * the service caches, rate-limits and degrades honestly.
 */
import { describe, expect, it } from "vitest";
import { getAdapter, type AdapterContext } from "../src/shared/stats/adapters";
import { StatsService } from "../src/shared/stats/service";
import { htmlToText, parseCount, squash } from "../src/shared/stats/text";
import type { Catalogue, Server, StatsConfig } from "../src/shared/types";

function ctxWith(body: string | ((url: string) => string)): AdapterContext {
  return {
    fetchText: async () => (typeof body === "string" ? body : body("")),
  };
}

function cfg(adapter: string, patch: Partial<StatsConfig> = {}): StatsConfig {
  return {
    adapter,
    sourceUrl: "https://example.com/status",
    label: "Test source",
    basis: "official-reported",
    ...patch,
  };
}

describe("text helpers", () => {
  it("strips tags and decodes entities", () => {
    const text = htmlToText("<div>Total&nbsp;players&nbsp;online: 1,234 &amp; more</div>");
    expect(text).toContain("1,234");
    expect(text).not.toContain("<div>");
  });

  it("parses counts with separators", () => {
    expect(parseCount("12,345")).toBe(12345);
    expect(parseCount("0")).toBe(0);
    expect(parseCount("n/a")).toBeNull();
    expect(parseCount(undefined)).toBeNull();
    expect(parseCount("")).toBeNull();
  });

  it("squashes whitespace for resilient matching", () => {
    expect(squash("  a \n\t b  ")).toBe("a b");
  });
});

describe("adapters", () => {
  it("warmane-home parses per-realm counts and the network total", async () => {
    const adapter = getAdapter("warmane-home")!;
    const body =
      "<html><body><div>Icecrown 8,950 players</div><div>Lordaeron 2,472 players</div>" +
      "<div>Total players online: 12,500</div></body></html>";
    const result = await adapter(
      ctxWith(body),
      cfg("warmane-home", {
        realmMap: { icecrown: "Icecrown", lordaeron: "Lordaeron" },
      }),
    );
    expect(result.networkOnline).toBe(12500);
    expect(result.realms.find((r) => r.realmId === "icecrown")).toMatchObject({
      online: 8950,
      status: "online",
    });
    expect(result.realms.find((r) => r.realmId === "lordaeron")).toMatchObject({ online: 2472 });
  });

  it("chromie-status parses the official online sentence", async () => {
    const adapter = getAdapter("chromie-status")!;
    const result = await adapter(
      ctxWith("<p>There are 467 players online</p>"),
      cfg("chromie-status", {
        realmMap: { chromie: "ChromieCraft" },
      }),
    );
    expect(result.networkOnline).toBe(467);
    expect(result.realms[0]).toMatchObject({ online: 467, status: "online" });
  });

  it("chromie-status reports unavailable (not zero) when the sentence is missing", async () => {
    const adapter = getAdapter("chromie-status")!;
    const result = await adapter(
      ctxWith("<p>maintenance page</p>"),
      cfg("chromie-status", {
        realmMap: { chromie: "ChromieCraft" },
      }),
    );
    expect(result.networkOnline).toBeNull();
    expect(result.realms[0]).toMatchObject({ online: null, status: "unknown" });
  });

  it("wowcircle-stat parses per-realm online lines", async () => {
    const adapter = getAdapter("wowcircle-stat")!;
    const body = "<div>x1 Online: 2,940</div><div>x100 Online: 1,210</div>";
    const result = await adapter(
      ctxWith(body),
      cfg("wowcircle-stat", {
        realmMap: { x1: "x1", x100: "x100" },
      }),
    );
    expect(result.realms.find((r) => r.realmId === "x1")).toMatchObject({
      online: 2940,
      status: "online",
    });
    expect(result.realms.find((r) => r.realmId === "x100")).toMatchObject({ online: 1210 });
    expect(result.networkOnline).toBeNull(); // totals come from the group header, not this pattern
  });

  it("firestorm-realms parses connected-player counts and archive 'Online' status", async () => {
    const adapter = getAdapter("firestorm-realms")!;
    const realmsBody =
      "<div>Silvermoon 3,499 connected players</div><div>Online PvE x3 Sylvanas</div>";
    const homeBody = "<div>3,662 Players online</div>";
    const result = await adapter(
      {
        fetchText: async (url) => (url.includes("welcome") ? realmsBody : homeBody),
      },
      cfg("firestorm-realms", {
        sourceUrl: "https://example.com/en/welcome/realms",
        totalUrl: "https://example.com/en/",
        realmMap: { silvermoon: "Silvermoon", sylvanas: "Sylvanas" },
      }),
    );
    expect(result.networkOnline).toBe(3662);
    expect(result.realms.find((r) => r.realmId === "silvermoon")).toMatchObject({
      online: 3499,
      status: "online",
    });
    // Archive realm: status only — never a fabricated count.
    expect(result.realms.find((r) => r.realmId === "sylvanas")).toMatchObject({
      online: null,
      status: "online",
    });
  });

  it("whitemane-home reads the network total and treats a printed 0 as unavailable", async () => {
    const adapter = getAdapter("whitemane-home")!;
    const body =
      "<div>Frostmourne Online 1,234 Players online now</div>" +
      "<div>Stormstout Coming Soon</div>" +
      "<div>3,206 players online</div>";
    const result = await adapter(
      ctxWith(body),
      cfg("whitemane-home", {
        realmMap: { frostmourne: "Frostmourne", stormstout: "Stormstout" },
      }),
    );
    expect(result.networkOnline).toBe(3206);
    expect(result.realms.find((r) => r.realmId === "frostmourne")).toMatchObject({
      online: 1234,
      status: "online",
    });
    expect(result.realms.find((r) => r.realmId === "stormstout")).toMatchObject({
      online: null,
      note: "Coming soon",
    });
  });

  it("sirus-realms-api reads is_live from the official JSON (no counts published)", async () => {
    const adapter = getAdapter("sirus-realms-api")!;
    const body = JSON.stringify([
      { name: "Sirus x5", is_live: true },
      { name: "Legacy x10", is_live: false },
    ]);
    const result = await adapter(
      ctxWith(body),
      cfg("sirus-realms-api", {
        realmMap: { sirus: "Sirus x5", legacy: "Legacy x10" },
      }),
    );
    expect(result.networkOnline).toBeNull();
    expect(result.realms.find((r) => r.realmId === "sirus")).toMatchObject({
      online: null,
      status: "online",
    });
    expect(result.realms.find((r) => r.realmId === "legacy")).toMatchObject({ status: "offline" });
  });

  it("tauri-status parses newline records with counts", async () => {
    const adapter = getAdapter("tauri-status")!;
    const body = [
      "1",
      "Evermoon",
      "evm",
      "logon.example.com",
      "3724",
      "1500",
      "Online",
      "Full",
      "",
    ].join("\n");
    const result = await adapter(
      ctxWith(body),
      cfg("tauri-status", {
        sourceUrl: "https://example.com/serverstatus.php",
        realmMap: { evermoon: "Evermoon" },
      }),
    );
    expect(result.realms[0]).toMatchObject({ online: 1500, status: "online" });
    expect(result.networkOnline).toBeNull();
  });

  it("ultimowow-status reports status only and never invents counts", async () => {
    const adapter = getAdapter("ultimowow-status")!;
    const body = "<div>Bennu WotLK | Online</div><div>Armaggeddon | Offline</div>";
    const result = await adapter(
      ctxWith(body),
      cfg("ultimowow-status", {
        realmMap: { bennu: "Bennu" },
      }),
    );
    expect(result.realms[0]).toMatchObject({ online: null, status: "online" });
    expect(result.networkOnline).toBeNull();
  });

  it("an unknown adapter id fails instead of returning fake data", () => {
    expect(getAdapter("does-not-exist")).toBeNull();
  });
});

/* ------------------------------------------------------------------ */
/* Service-level behaviour                                            */
/* ------------------------------------------------------------------ */

function makeServer(over: Partial<Server> = {}): Server {
  return {
    id: "testserver",
    name: "Test Server",
    tagline: "t",
    website: "https://example.com/",
    accent: "#57c7d8",
    description: "d",
    features: ["f"],
    languages: ["en"],
    expansions: [{ name: "WotLK", fullName: "Wrath", client: "3.3.5a" }],
    rules: { pvp: true, pve: false, rp: false },
    blizzlike: { classification: "blizzlike", rationale: "r", xpRate: "x1", customClasses: false },
    installSupport: "guided",
    clientDownloads: [],
    connection: { type: "realmlist", value: "logon.example.com" },
    executableCandidates: ["Wow.exe"],
    realms: [
      {
        id: "one",
        name: "One",
        expansion: "WotLK",
        client: "3.3.5a",
        type: "PvE",
        xpRate: "x1",
        blizzlike: "blizzlike",
        released: true,
      },
    ],
    verifiedOn: "2026-12-07",
    status: "active",
    ...over,
  };
}

function makeCatalogue(servers: Server[]): Catalogue {
  return {
    schemaVersion: 1,
    catalogueVersion: "2026-12-07",
    remoteUrl: "https://example.com/catalogue.json",
    servers,
    closedServers: [],
  };
}

describe("StatsService", () => {
  it("caches a successful fetch for the TTL (no double-hitting sources)", async () => {
    let calls = 0;
    const service = new StatsService({
      fetchText: async () => {
        calls += 1;
        return "<div>One 100 players</div><div>Total players online: 100</div>";
      },
    });
    const cat = makeCatalogue([
      makeServer({ stats: cfg("warmane-home", { realmMap: { one: "One" } }) }),
    ]);

    const first = await service.refresh(cat);
    const second = await service.refresh(cat);
    expect(calls).toBe(1);
    expect(first.testserver!.networkOnline).toBe(100);
    expect(second.testserver!.stale).toBe(false);
  });

  it("returns cached values marked stale when a refresh fails", async () => {
    let calls = 0;
    let time = 1_000_000;
    const service = new StatsService({
      now: () => time,
      ttlMs: 1000,
      forceMinIntervalMs: 0,
      fetchText: async () => {
        calls += 1;
        if (calls > 1) throw new Error("network down");
        return "<div>Total players online: 42</div>";
      },
    });
    const cat = makeCatalogue([
      makeServer({ stats: cfg("warmane-home", { realmMap: { one: "One" } }) }),
    ]);

    await service.refresh(cat, undefined, true);
    time += 5000; // past TTL so the next force really refetches
    const after = await service.refresh(cat, undefined, true);
    expect(after.testserver!.ok).toBe(false);
    expect(after.testserver!.stale).toBe(true);
    expect(after.testserver!.networkOnline).toBe(42); // cached figure, clearly flagged stale
    expect(after.testserver!.error).toContain("unavailable");
  });

  it("honours the force rate limit even on manual refresh", async () => {
    let calls = 0;
    const service = new StatsService({
      forceMinIntervalMs: 60_000,
      fetchText: async () => {
        calls += 1;
        return "<div>Total players online: 7</div>";
      },
    });
    const cat = makeCatalogue([
      makeServer({ stats: cfg("warmane-home", { realmMap: { one: "One" } }) }),
    ]);

    await service.refresh(cat, undefined, true);
    await service.refresh(cat, undefined, true); // within force interval → cache
    expect(calls).toBe(1);
  });

  it("reports unknown realms as unavailable rather than zero", async () => {
    const service = new StatsService({ fetchText: async () => "<p>maintenance</p>" });
    const cat = makeCatalogue([
      makeServer({ stats: cfg("warmane-home", { realmMap: { one: "One" } }) }),
    ]);
    const result = await service.refresh(cat, undefined, true);
    expect(result.testserver!.realms[0]).toMatchObject({ online: null, status: "unknown" });
  });

  it("servers without a stats source report 'no source' honestly (ok, null counts)", async () => {
    const service = new StatsService({ fetchText: async () => "never called" });
    const cat = makeCatalogue([makeServer()]);
    const result = await service.refresh(cat, undefined, true);
    expect(result.testserver!.ok).toBe(true);
    expect(result.testserver!.networkOnline).toBeNull();
    expect(result.testserver!.fetchedAt).toBeNull();
  });

  it("coalesces concurrent refreshes of the same server", async () => {
    let calls = 0;
    const service = new StatsService({
      fetchText: async () => {
        calls += 1;
        await new Promise((r) => setTimeout(r, 20));
        return "<div>Total players online: 5</div>";
      },
    });
    const cat = makeCatalogue([
      makeServer({ stats: cfg("warmane-home", { realmMap: { one: "One" } }) }),
    ]);
    await Promise.all([
      service.refresh(cat, undefined, true),
      service.refresh(cat, undefined, true),
    ]);
    expect(calls).toBe(1);
  });
});
