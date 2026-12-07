/**
 * Shared Game Library: interchangeability rules, reuse planning, client
 * ids and the single-launch lock (stale detection, contention).
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  areInterchangeable,
  canRegisterAsShared,
  clientIdFromFingerprint,
  planReuse,
  type ClientRecord,
} from "../src/shared/clients/rules";
import { ClientLock, isStale, pidAlive, type LockState } from "../src/shared/clients/lock";
import type { ClientFingerprint } from "../src/shared/scan/fingerprint";
import type { DetectionReport } from "../src/shared/scan/report";

function fp(over: Partial<ClientFingerprint> = {}): ClientFingerprint {
  return {
    exeName: "Wow.exe",
    exeSizeBytes: 123,
    exeSha256: "a".repeat(64),
    exeFileVersion: null,
    buildInfo: null,
    dataLayout: "mpq",
    dataEntries: ["common.MPQ"],
    locales: ["enUS"],
    dataBytes: 1000,
    ...over,
  };
}

function record(over: Partial<ClientRecord> = {}): ClientRecord {
  const fingerprint = over.fingerprint ?? fp();
  return {
    id: clientIdFromFingerprint(fingerprint),
    path: "D:\\Games\\WoW335",
    expansion: "WotLK",
    client: "3.3.5a",
    build: null,
    fingerprint,
    approxSizeBytes: 1000,
    verifiedAt: Date.now(),
    originalProtected: false,
    ignored: false,
    ...over,
  };
}

describe("areInterchangeable", () => {
  it("accepts identical fingerprints", () => {
    const a = record();
    const b = record({ path: "E:\\Elsewhere" });
    expect(areInterchangeable(a, b)).toBe(true);
  });

  it("rejects different client versions", () => {
    const a = record();
    const b = record({ client: "7.3.5", expansion: "Legion" });
    expect(areInterchangeable(a, b)).toBe(false);
  });

  it("rejects same version but different executable digests", () => {
    const a = record();
    const b = record({ fingerprint: fp({ exeSha256: "b".repeat(64) }) });
    expect(areInterchangeable(a, b)).toBe(false);
  });

  it("requires matching data layout when a digest is missing", () => {
    const a = record({ fingerprint: fp({ exeSha256: null }) });
    const b = record({ fingerprint: fp({ exeSha256: null }) });
    expect(areInterchangeable(a, b)).toBe(true);
    const casc = record({ fingerprint: fp({ exeSha256: null, dataLayout: "casc" }) });
    expect(areInterchangeable(a, casc)).toBe(false);
  });

  it("never treats unknown versions as interchangeable", () => {
    const a = record({ client: null });
    const b = record({ client: null, path: "D:\\Other" });
    expect(areInterchangeable(a, b)).toBe(false);
  });
});

describe("canRegisterAsShared", () => {
  const report = (over: Partial<DetectionReport>): DetectionReport =>
    ({
      path: "D:\\x",
      status: "likely-match",
      statusLabel: "LIKELY MATCH",
      expansion: "WotLK",
      client: "3.3.5a",
      build: null,
      confidence: "medium",
      evidence: [],
      problems: [],
      fingerprint: fp(),
      approxSizeBytes: 1,
      compatibleServers: [],
      targetMatch: null,
      ...over,
    }) as DetectionReport;

  it("accepts complete installations only", () => {
    expect(canRegisterAsShared(report({}))).toBe(true);
    expect(canRegisterAsShared(report({ status: "incomplete-installation" }))).toBe(false);
    expect(canRegisterAsShared(report({ fingerprint: fp({ exeName: null }) }))).toBe(false);
    expect(canRegisterAsShared(report({ fingerprint: fp({ dataLayout: "none" }) }))).toBe(false);
  });
});

describe("planReuse", () => {
  it("offers reuse + copy + download when a compatible client exists", () => {
    const options = planReuse({
      existing: [record()],
      requiredClient: "3.3.5a",
      requiredBytes: 20_000_000_000,
      canShare: true,
    });
    expect(options.map((o) => o.kind)).toEqual(["reuse-shared", "independent-copy", "download"]);
    expect(options[0]!.bytes).toBe(0);
    expect(options[1]!.bytes).toBe(20_000_000_000);
    expect(options[0]!.explanation).toMatch(/no new game files/);
  });

  it("never offers sharing when the server needs its own files", () => {
    const options = planReuse({
      existing: [record()],
      requiredClient: "3.3.5a",
      requiredBytes: 1,
      canShare: false,
    });
    expect(options.some((o) => o.kind === "reuse-shared")).toBe(false);
    expect(options.some((o) => o.kind === "independent-copy")).toBe(true);
  });

  it("only lists genuinely matching clients", () => {
    const options = planReuse({
      existing: [record({ client: "7.3.5" })],
      requiredClient: "3.3.5a",
      requiredBytes: 1,
      canShare: true,
    });
    expect(options.map((o) => o.kind)).toEqual(["download"]);
    expect(options[0]!.explanation).toMatch(/No compatible/);
  });

  it("quantifies savings for reuse", () => {
    const options = planReuse({
      existing: [record()],
      requiredClient: "3.3.5a",
      requiredBytes: 20_000_000_000,
      canShare: true,
    });
    const reuse = options.find((o) => o.kind === "reuse-shared")!;
    expect(reuse.bytes).toBe(0);
  });
});

describe("ClientLock", () => {
  let lockDir: string;
  let lock: ClientLock;

  beforeEach(async () => {
    lockDir = await fs.mkdtemp(path.join(os.tmpdir(), "rd-lock-"));
    lock = new ClientLock(lockDir);
  });

  afterEach(async () => {
    await fs.rm(lockDir, { recursive: true, force: true });
  });

  it("acquires, contends and releases", async () => {
    expect(await lock.acquire("client-1", "install-a")).toBe(true);
    const check = await lock.check("client-1");
    expect(check.held).toBe(true);
    expect(check.state?.ownerId).toBe("install-a");

    // Second profile cannot take the same physical client.
    expect(await lock.acquire("client-1", "install-b")).toBe(false);

    // Same owner may re-acquire (idempotent re-entry).
    expect(await lock.acquire("client-1", "install-a")).toBe(true);

    await lock.release("client-1", "install-a");
    expect((await lock.check("client-1")).held).toBe(false);
    expect(await lock.acquire("client-1", "install-b")).toBe(true);
  });

  it("does not let one owner release another's lock", async () => {
    await lock.acquire("client-1", "install-a");
    await lock.release("client-1", "install-b");
    expect((await lock.check("client-1")).held).toBe(true);
  });

  it("replaces stale locks (dead pid)", async () => {
    const stale: LockState = {
      clientId: "client-1",
      ownerId: "old",
      pid: 999_999_999, // certainly dead
      acquiredAt: Date.now(),
    };
    await fs.writeFile(path.join(lockDir, "client-1.lock.json"), JSON.stringify(stale));
    const check = await lock.check("client-1");
    expect(check.held).toBe(false);
    expect(check.stale).toBe(true);
    expect(await lock.acquire("client-1", "new-owner")).toBe(true);
  });

  it("pidAlive is honest about the current process", () => {
    expect(pidAlive(process.pid)).toBe(true);
    expect(pidAlive(999_999_999)).toBe(false);
    expect(pidAlive(-1)).toBe(false);
  });

  it("isStale honours the max age", () => {
    const state: LockState = { clientId: "c", ownerId: "o", pid: process.pid, acquiredAt: 1000 };
    expect(isStale(state, true, 2000, 10_000)).toBe(false);
    expect(isStale(state, true, 20_000, 10_000)).toBe(true);
    expect(isStale(state, false, 2000)).toBe(true);
  });
});
