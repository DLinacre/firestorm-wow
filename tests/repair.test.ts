/**
 * Library store tests: registration, configuration, checks, repairs,
 * realm switching and guarded removal — the Installed-games features.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { LibraryStore } from "../src/main/library";
import { readConnection } from "../src/shared/gameconfig/connection";
import type { Catalogue, Server } from "../src/shared/types";

const SERVER: Server = {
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
  connection: { type: "realmlist", value: "logon.testserver.example.com" },
  executableCandidates: ["Wow.exe"],
  realms: [
    {
      id: "one",
      name: "Realm One",
      expansion: "WotLK",
      client: "3.3.5a",
      type: "PvE",
      xpRate: "x1",
      blizzlike: "blizzlike",
      released: true,
    },
    {
      id: "two",
      name: "Realm Two",
      expansion: "WotLK",
      client: "3.3.5a",
      type: "PvP",
      xpRate: "x3",
      blizzlike: "mostly-blizzlike",
      released: true,
      connection: { type: "realmlist", value: "realm2.testserver.example.com" },
    },
  ],
  verifiedOn: "2026-12-07",
  status: "active",
};

const CATALOGUE: Catalogue = {
  schemaVersion: 1,
  catalogueVersion: "2026-12-07",
  remoteUrl: "https://example.com/catalogue.json",
  servers: [SERVER],
  closedServers: [],
};

async function makeFakeGame(dir: string): Promise<string> {
  const game = path.join(dir, "client");
  await fs.mkdir(path.join(game, "Data", "enGB"), { recursive: true });
  await fs.writeFile(path.join(game, "Wow.exe"), "fake windows binary", "utf8");
  await fs.writeFile(
    path.join(game, "Data", "enGB", "realmlist.wtf"),
    "set realmlist original.example.com\n",
    "utf8",
  );
  return game;
}

describe("LibraryStore", () => {
  let root: string;
  let dataDir: string;
  let store: LibraryStore;

  beforeEach(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), "wsh-lib-"));
    dataDir = path.join(root, "data");
    await fs.mkdir(dataDir, { recursive: true });
    store = new LibraryStore({ dataDir });
  });

  afterEach(async () => {
    await fs.rm(root, { recursive: true, force: true });
  });

  it("registers an imported folder, writes the realmlist and keeps a backup", async () => {
    const game = await makeFakeGame(root);
    const { entry, messages } = await store.add({
      server: SERVER,
      realmId: "one",
      sourcePath: game,
      copy: false,
      libraryRoot: path.join(root, "library"),
      client: "3.3.5a",
      expansion: "WotLK",
    });

    expect(entry.origin).toBe("in-place");
    expect(entry.configured).toBe(true);
    expect(entry.realmId).toBe("one");
    expect(messages.join(" ")).toMatch(/Connection configured/);

    const conn = await readConnection(game);
    expect(conn.realmlist).toBe("logon.testserver.example.com");

    const backup = await fs.readFile(
      path.join(game, "Data", "enGB", "realmlist.wtf.wsh-backup"),
      "utf8",
    );
    expect(backup).toContain("original.example.com");

    const listed = await store.list();
    expect(listed).toHaveLength(1);
  });

  it("copies into the library when asked and records origin as copy", async () => {
    const game = await makeFakeGame(root);
    const libraryRoot = path.join(root, "library");
    const { entry } = await store.add({
      server: SERVER,
      realmId: "one",
      sourcePath: game,
      copy: true,
      libraryRoot,
      client: "3.3.5a",
      expansion: "WotLK",
    });

    expect(entry.origin).toBe("copy");
    expect(entry.path.startsWith(libraryRoot)).toBe(true);
    expect(path.basename(entry.path)).toBe("Realm One");
    await fs.stat(path.join(entry.path, "Wow.exe")); // the copy exists
    // The original stays untouched and still has its original realmlist.
    const original = await fs.readFile(path.join(game, "Data", "enGB", "realmlist.wtf"), "utf8");
    expect(original).toContain("original.example.com");
  });

  it("refuses unsafe paths and duplicate registrations", async () => {
    const game = await makeFakeGame(root);
    await expect(
      store.add({
        server: SERVER,
        realmId: "one",
        sourcePath: "relative/path",
        copy: false,
        libraryRoot: path.join(root, "library"),
        client: "3.3.5a",
        expansion: "WotLK",
      }),
    ).rejects.toThrow(/safe/i);

    await store.add({
      server: SERVER,
      realmId: "one",
      sourcePath: game,
      copy: false,
      libraryRoot: path.join(root, "library"),
      client: "3.3.5a",
      expansion: "WotLK",
    });
    await expect(
      store.add({
        server: SERVER,
        realmId: "one",
        sourcePath: game,
        copy: false,
        libraryRoot: path.join(root, "library"),
        client: "3.3.5a",
        expansion: "WotLK",
      }),
    ).rejects.toThrow(/already registered/i);
  });

  it("refuses a folder that does not look like a game", async () => {
    const empty = path.join(root, "empty");
    await fs.mkdir(empty, { recursive: true });
    await expect(
      store.add({
        server: SERVER,
        realmId: "one",
        sourcePath: empty,
        copy: false,
        libraryRoot: path.join(root, "library"),
        client: "3.3.5a",
        expansion: "WotLK",
      }),
    ).rejects.toThrow(/executable/i);
  });

  it("refuses a confidently-detected client of the wrong version", async () => {
    const game = await makeFakeGame(root);
    // A Legion-era .build.info gives a high-confidence mismatch.
    await fs.writeFile(path.join(game, ".build.info"), "wow-build 7.3.5.12340\n", "utf8");
    await expect(
      store.add({
        server: SERVER,
        realmId: "one",
        sourcePath: game,
        copy: false,
        libraryRoot: path.join(root, "library"),
        client: "3.3.5a",
        expansion: "WotLK",
      }),
    ).rejects.toThrow(/requires 3\.3\.5a/);
  });

  it("check reports health and flags damage", async () => {
    const game = await makeFakeGame(root);
    const { entry } = await store.add({
      server: SERVER,
      realmId: "one",
      sourcePath: game,
      copy: false,
      libraryRoot: path.join(root, "library"),
      client: "3.3.5a",
      expansion: "WotLK",
    });

    const healthy = await store.check(entry.id);
    expect(healthy.healthy).toBe(true);
    expect(healthy.messages.join(" ")).toMatch(/executable present/i);

    await fs.rm(path.join(game, "Data"), { recursive: true });
    const damaged = await store.check(entry.id);
    expect(damaged.healthy).toBe(false);
    expect(damaged.messages.join(" ")).toMatch(/Data folder missing/i);
  });

  it("repair re-applies the connection after damage and reports what it did", async () => {
    const game = await makeFakeGame(root);
    const { entry } = await store.add({
      server: SERVER,
      realmId: "one",
      sourcePath: game,
      copy: false,
      libraryRoot: path.join(root, "library"),
      client: "3.3.5a",
      expansion: "WotLK",
    });

    // Simulate a broken configuration.
    await fs.writeFile(
      path.join(game, "Data", "enGB", "realmlist.wtf"),
      "set realmlist wrong.example.com\n",
      "utf8",
    );
    const repaired = await store.repair(entry.id, CATALOGUE);
    expect(repaired.messages.join(" ")).toMatch(/Connection re-applied/);
    const conn = await readConnection(game);
    expect(conn.realmlist).toBe("logon.testserver.example.com");
  });

  it("repair fails loudly when game files are missing", async () => {
    const game = await makeFakeGame(root);
    const { entry } = await store.add({
      server: SERVER,
      realmId: "one",
      sourcePath: game,
      copy: false,
      libraryRoot: path.join(root, "library"),
      client: "3.3.5a",
      expansion: "WotLK",
    });
    await fs.rm(path.join(game, "Data"), { recursive: true });
    await expect(store.repair(entry.id, CATALOGUE)).rejects.toThrow(/Data folder is missing/);
  });

  it("setRealm switches the configuration to the realm's own realmlist", async () => {
    const game = await makeFakeGame(root);
    const { entry } = await store.add({
      server: SERVER,
      realmId: "one",
      sourcePath: game,
      copy: false,
      libraryRoot: path.join(root, "library"),
      client: "3.3.5a",
      expansion: "WotLK",
    });

    const updated = await store.setRealm(entry.id, "two", CATALOGUE);
    expect(updated.realmId).toBe("two");
    const conn = await readConnection(game);
    expect(conn.realmlist).toBe("realm2.testserver.example.com");

    const back = await store.setRealm(entry.id, "one", CATALOGUE);
    expect(back.realmId).toBe("one");
    const connBack = await readConnection(game);
    expect(connBack.realmlist).toBe("logon.testserver.example.com");
  });

  it("restoreOriginalConfig puts back the user's pre-Hub settings", async () => {
    const game = await makeFakeGame(root);
    const { entry } = await store.add({
      server: SERVER,
      realmId: "one",
      sourcePath: game,
      copy: false,
      libraryRoot: path.join(root, "library"),
      client: "3.3.5a",
      expansion: "WotLK",
    });

    const restored = await store.restoreOriginalConfig(entry.id);
    expect(restored.length).toBeGreaterThan(0);
    const conn = await readConnection(game);
    expect(conn.realmlist).toBe("original.example.com");
  });

  it("removes an entry without deleting files, and refuses unsafe deletions", async () => {
    const game = await makeFakeGame(root);
    const libraryRoot = path.join(root, "library");
    const { entry } = await store.add({
      server: SERVER,
      realmId: "one",
      sourcePath: game,
      copy: false,
      libraryRoot,
      client: "3.3.5a",
      expansion: "WotLK",
    });

    // Deleting files outside the library folder is refused.
    await expect(store.remove(entry.id, true, [libraryRoot])).rejects.toThrow(
      /outside the WoW Private Servers library folder/i,
    );

    // Deregistration without deletion is allowed (files stay where they are).
    await store.remove(entry.id, false, [libraryRoot]);
    expect(await store.list()).toHaveLength(0);
    await fs.stat(game); // still on disk
  });

  it("deletes files when they are inside the library root", async () => {
    const game = await makeFakeGame(root);
    const libraryRoot = path.join(root, "library");
    const { entry } = await store.add({
      server: SERVER,
      realmId: "one",
      sourcePath: game,
      copy: true,
      libraryRoot,
      client: "3.3.5a",
      expansion: "WotLK",
    });

    const installedPath = entry.path;
    await store.remove(entry.id, true, [libraryRoot]);
    expect(await store.list()).toHaveLength(0);
    await expect(fs.stat(installedPath)).rejects.toThrow();
    // The original import folder is untouched.
    await fs.stat(game);
  });

  it("markPlayed records a play timestamp", async () => {
    const game = await makeFakeGame(root);
    const { entry } = await store.add({
      server: SERVER,
      realmId: "one",
      sourcePath: game,
      copy: false,
      libraryRoot: path.join(root, "library"),
      client: "3.3.5a",
      expansion: "WotLK",
    });
    await store.markPlayed(entry.id);
    const [listed] = await store.list();
    expect(listed!.lastPlayedAt).not.toBeNull();
  });
});
