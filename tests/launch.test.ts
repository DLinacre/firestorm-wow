/** Launch behaviour: honest failures, never a silent no-op. */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { launchInstall } from "../src/main/library";
import type { InstallEntry } from "../src/shared/types";

function entryOver(over: Partial<InstallEntry>): InstallEntry {
  return {
    id: "install-1",
    serverId: "testserver",
    realmId: "one",
    path: "/tmp/placeholder",
    client: "3.3.5a",
    expansion: "WotLK",
    executablePath: "/tmp/placeholder/Wow.exe",
    origin: "in-place",
    createdAt: Date.now(),
    lastPlayedAt: null,
    configBackups: [],
    configured: true,
    ...over,
  };
}

describe("launchInstall", () => {
  let dir: string;

  beforeEach(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), "wsh-launch-"));
  });

  afterEach(async () => {
    await fs.rm(dir, { recursive: true, force: true });
  });

  it("refuses a non-Windows executable path", () => {
    const result = launchInstall(entryOver({ executablePath: path.join(dir, "game.sh") }));
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/Windows program/);
  });

  it("reports a missing executable instead of pretending to start", async () => {
    const exe = path.join(dir, "Wow.exe");
    const result = launchInstall(entryOver({ path: dir, executablePath: exe }));
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/not found/i);
  });

  it("reports a missing installation folder", async () => {
    const result = launchInstall(
      entryOver({
        path: path.join(dir, "gone"),
        executablePath: path.join(dir, "gone", "Wow.exe"),
      }),
    );
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/not found/i);
  });

  it("accepts an existing executable", async () => {
    const exe = path.join(dir, "Wow.exe");
    await fs.writeFile(exe, "fake windows binary", "utf8");
    const result = launchInstall(entryOver({ path: dir, executablePath: exe }));
    expect(result.ok).toBe(true);
  });
});
