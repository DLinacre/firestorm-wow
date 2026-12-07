/**
 * Wizard-core tests: path safety, zip-entry safety, client matching and
 * connection configuration (the logic behind steps 3–5 of the wizard).
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  isSafeArchiveEntry,
  isSafeInstallPath,
  isInside,
  defaultLibraryRoot,
} from "../src/shared/gameconfig/paths";
import { libraryTargetPath, sanitizePathSegment, joinPath } from "../src/shared/util/paths";
import { matchClient, matchExplanation } from "../src/shared/gameconfig/detect";
import {
  applyConnection,
  readConnection,
  readWtfSetting,
  restoreBackups,
} from "../src/shared/gameconfig/connection";
import type { DetectedClient } from "../src/shared/types";

describe("install path safety", () => {
  it("accepts ordinary absolute folders", () => {
    expect(isSafeInstallPath("C:\\Games\\WoW Private Servers")).toBe(true);
    expect(isSafeInstallPath("/home/user/Games/WoW")).toBe(true);
    expect(isSafeInstallPath("C:/Games/My Server")).toBe(true);
  });

  it("rejects relative, root and traversal paths", () => {
    expect(isSafeInstallPath("relative/folder")).toBe(false);
    expect(isSafeInstallPath("")).toBe(false);
    expect(isSafeInstallPath("C:\\")).toBe(false);
    expect(isSafeInstallPath("/")).toBe(false);
    expect(isSafeInstallPath("C:\\Games\\..\\..\\Windows")).toBe(false);
    expect(isSafeInstallPath("C:\\Games\\ok\0bad")).toBe(false);
  });

  it("isInside only reports true for children", () => {
    expect(isInside("/a/b", "/a/b/c")).toBe(true);
    expect(isInside("/a/b", "/a/b")).toBe(true);
    expect(isInside("/a/b", "/a/bc")).toBe(false);
    expect(isInside("/a/b", "/a")).toBe(false);
  });

  it("default library root follows the platform", () => {
    expect(defaultLibraryRoot("win32")).toBe("C:\\Games\\WoW Private Servers");
    expect(defaultLibraryRoot("linux")).toContain("Games");
  });
});

describe("library target paths", () => {
  it("sanitises Windows-invalid characters from names", () => {
    expect(sanitizePathSegment('My<>:"/\\|?*Server')).toBe("MyServer");
    expect(sanitizePathSegment("Trailing. ")).toBe("Trailing");
  });

  it("builds a two-level folder under the root", () => {
    expect(libraryTargetPath("C:\\Games\\WoW Private Servers", "Warmane", "Icecrown")).toBe(
      "C:\\Games\\WoW Private Servers\\Warmane\\Icecrown",
    );
    expect(libraryTargetPath("/home/user/games", "Warmane", "Icecrown")).toBe(
      "/home/user/games/Warmane/Icecrown",
    );
  });

  it("joinPath uses the root's separator style", () => {
    expect(joinPath("C:\\Games", "a", "b")).toBe("C:\\Games\\a\\b");
    expect(joinPath("/srv/games", "a", "b")).toBe("/srv/games/a/b");
  });
});

describe("zip entry safety", () => {
  it("accepts ordinary relative entries", () => {
    expect(isSafeArchiveEntry("Wow.exe")).toBe(true);
    expect(isSafeArchiveEntry("Data/enGB/realmlist.wtf")).toBe(true);
    expect(isSafeArchiveEntry("Data\\enUS\\foo.mpq")).toBe(true);
  });

  it("rejects zip-slip attempts", () => {
    expect(isSafeArchiveEntry("../evil.exe")).toBe(false);
    expect(isSafeArchiveEntry("a/../../evil.exe")).toBe(false);
    expect(isSafeArchiveEntry("/etc/passwd")).toBe(false);
    expect(isSafeArchiveEntry("C:\\Windows\\System32\\evil.dll")).toBe(false);
    expect(isSafeArchiveEntry("..\\..\\evil.exe")).toBe(false);
    expect(isSafeArchiveEntry("")).toBe(false);
    expect(isSafeArchiveEntry("bad\0name")).toBe(false);
  });
});

describe("client matching", () => {
  const detected = (
    client: string | null,
    confidence: DetectedClient["confidence"] = "high",
  ): DetectedClient => ({
    expansion: null,
    client,
    confidence,
    evidence: [],
    problems: [],
  });

  it("accepts an exact match", () => {
    expect(matchClient(detected("3.3.5a"), "3.3.5a")).toBe("exact");
  });

  it("treats a confidently-detected different client as a mismatch", () => {
    expect(matchClient(detected("7.3.5"), "3.3.5a")).toBe("mismatch");
  });

  it("never silently imports an unconfirmed client", () => {
    expect(matchClient(detected(null, "low"), "3.3.5a")).toBe("unknown");
    expect(matchClient(detected("3.3.5a", "low"), "3.3.5a")).toBe("unknown");
  });

  it("explains the outcome in plain language", () => {
    expect(matchExplanation("mismatch", "7.3.5", "3.3.5a")).toContain("requires 3.3.5a");
    expect(matchExplanation("unknown", null, "3.3.5a")).toContain("Could not confirm");
  });
});

describe("connection configuration", () => {
  let dir: string;

  beforeEach(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), "wsh-conn-"));
    await fs.mkdir(path.join(dir, "Data", "enGB"), { recursive: true });
    await fs.mkdir(path.join(dir, "Data", "enUS"), { recursive: true });
  });

  afterEach(async () => {
    await fs.rm(dir, { recursive: true, force: true });
  });

  it("writes realmlist.wtf into every locale folder and backs up originals", async () => {
    const original = "set realmlist logon.old.example.com\n";
    await fs.writeFile(path.join(dir, "Data", "enGB", "realmlist.wtf"), original, "utf8");
    await fs.writeFile(path.join(dir, "Data", "enUS", "realmlist.wtf"), original, "utf8");

    const result = await applyConnection(dir, {
      type: "realmlist",
      value: "logon.new.example.com",
    });
    expect(result.applied).toBe(true);
    expect(result.written.length).toBeGreaterThanOrEqual(2);
    expect(result.backups.length).toBe(2);

    const enGB = await fs.readFile(path.join(dir, "Data", "enGB", "realmlist.wtf"), "utf8");
    expect(enGB).toContain("logon.new.example.com");

    // Original preserved as a .wsh-backup exactly once.
    const backup = await fs.readFile(
      path.join(dir, "Data", "enGB", "realmlist.wtf.wsh-backup"),
      "utf8",
    );
    expect(backup).toBe(original);

    // Idempotent: applying again does not re-record or corrupt anything.
    const again = await applyConnection(
      dir,
      { type: "realmlist", value: "logon.new.example.com" },
      result.backups,
    );
    expect(again.backups.length).toBe(2);
    const enGB2 = await fs.readFile(path.join(dir, "Data", "enGB", "realmlist.wtf"), "utf8");
    expect(enGB2).toBe(enGB);
  });

  it("creates the standard locale folder when none exists", async () => {
    await fs.rm(path.join(dir, "Data", "enGB"), { recursive: true });
    await fs.rm(path.join(dir, "Data", "enUS"), { recursive: true });
    const result = await applyConnection(dir, { type: "realmlist", value: "logon.example.com" });
    expect(result.applied).toBe(true);
    const created = await fs.readFile(path.join(dir, "Data", "enUS", "realmlist.wtf"), "utf8");
    expect(created).toContain("logon.example.com");
  });

  it("upserts SET portal in WTF/Config.wtf without duplicating lines", async () => {
    await fs.mkdir(path.join(dir, "WTF"), { recursive: true });
    await fs.writeFile(
      path.join(dir, "WTF", "Config.wtf"),
      'SET portal "old.example.com"\nSET gxApi "0"\n',
      "utf8",
    );
    await applyConnection(dir, { type: "config-portal", value: "hu2.logon.example.com" });
    const content = await fs.readFile(path.join(dir, "WTF", "Config.wtf"), "utf8");
    expect(readWtfSetting(content, "portal")).toBe("hu2.logon.example.com");
    expect(content.match(/SET portal/gi)?.length).toBe(1);
    expect(content).toContain('SET gxApi "0"'); // unrelated settings untouched

    await applyConnection(dir, { type: "config-portal", value: "other.example.com" });
    const content2 = await fs.readFile(path.join(dir, "WTF", "Config.wtf"), "utf8");
    expect(readWtfSetting(content2, "portal")).toBe("other.example.com");
    expect(content2.match(/SET portal/gi)?.length).toBe(1);
  });

  it("keeps Config.wtf realmlist in sync for realmlist-type servers", async () => {
    await fs.mkdir(path.join(dir, "WTF"), { recursive: true });
    await fs.writeFile(
      path.join(dir, "WTF", "Config.wtf"),
      'SET realmlist "stale.example.com"\n',
      "utf8",
    );
    await applyConnection(dir, { type: "realmlist", value: "logon.example.com" });
    const content = await fs.readFile(path.join(dir, "WTF", "Config.wtf"), "utf8");
    expect(readWtfSetting(content, "realmlist")).toBe("logon.example.com");
  });

  it("launcher connections apply without touching files; guide connections flag manual work", async () => {
    const launcher = await applyConnection(dir, { type: "launcher" });
    expect(launcher.applied).toBe(true);
    expect(launcher.written).toHaveLength(0);

    const guide = await applyConnection(dir, { type: "guide" });
    expect(guide.applied).toBe(false);
    expect(guide.written).toHaveLength(0);
  });

  it("restoreBackups puts the original file back", async () => {
    const original = "set realmlist original.example.com\n";
    await fs.writeFile(path.join(dir, "Data", "enGB", "realmlist.wtf"), original, "utf8");
    const result = await applyConnection(dir, { type: "realmlist", value: "new.example.com" });

    const changed = await fs.readFile(path.join(dir, "Data", "enGB", "realmlist.wtf"), "utf8");
    expect(changed).toContain("new.example.com");

    const restored = await restoreBackups(result.backups);
    expect(restored.length).toBeGreaterThan(0);
    const back = await fs.readFile(path.join(dir, "Data", "enGB", "realmlist.wtf"), "utf8");
    expect(back).toBe(original);
  });

  it("readConnection reports the live settings", async () => {
    await applyConnection(dir, { type: "config-portal", value: "portal.example.com" });
    const read = await readConnection(dir);
    expect(read.portal).toBe("portal.example.com");
  });
});
