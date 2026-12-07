/**
 * Game discovery: walker safety (reparse points, depth, cancellation),
 * quick-scan locations, fingerprinting, detection classification and the
 * six promised detection statuses.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { walk, nodeWalkFs, type WalkFs } from "../src/shared/scan/walk";
import { quickScanLocations } from "../src/shared/scan/locations";
import { fingerprintClient } from "../src/shared/scan/fingerprint";
import { classifyDetection, compatibleServersFor, STATUS_LABELS } from "../src/shared/scan/report";
import type { DetectedClient, Server } from "../src/shared/types";

let dir: string;

beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), "rd-scan-"));
});

afterEach(async () => {
  await fs.rm(dir, { recursive: true, force: true });
});

async function makeTree(spec: Record<string, "file" | "dir">): Promise<void> {
  for (const [rel, kind] of Object.entries(spec)) {
    const full = path.join(dir, rel);
    if (kind === "dir") await fs.mkdir(full, { recursive: true });
    else {
      await fs.mkdir(path.dirname(full), { recursive: true });
      await fs.writeFile(full, "x");
    }
  }
}

describe("walk", () => {
  it("collects directories and files", async () => {
    await makeTree({ "a/file.txt": "file", "a/b/file2.txt": "file", "root.txt": "file" });
    const result = await walk(dir, nodeWalkFs(), { maxDepth: 4 });
    expect(result.cancelled).toBe(false);
    expect(result.dirs.length).toBeGreaterThanOrEqual(3);
    expect(result.filesSeen).toBe(3);
  });

  it("does not follow symlinks (loop-proof)", async () => {
    await makeTree({ "real/inner.txt": "file" });
    // Create a symlink loop: real/loop -> real
    await fs.symlink(path.join(dir, "real"), path.join(dir, "real", "loop"), "dir");
    const result = await walk(dir, nodeWalkFs(), { maxDepth: 8 });
    const skippedPaths = result.skipped.map((s) => s.path);
    expect(skippedPaths.some((p) => p.includes("loop"))).toBe(true);
    // No explosion: directory count stays small.
    expect(result.dirsVisited).toBeLessThan(10);
  });

  it("records access-denied folders instead of failing", async () => {
    await makeTree({ "ok/file.txt": "file", "locked/file.txt": "file" });
    const failing: WalkFs = {
      ...nodeWalkFs(),
      async readdir(target) {
        if (target.includes("locked")) {
          const err = new Error("denied") as NodeJS.ErrnoException;
          err.code = "EACCES";
          throw err;
        }
        return nodeWalkFs().readdir(target);
      },
    };
    const result = await walk(dir, failing, {});
    expect(
      result.skipped.some((s) => s.reason === "access-denied" && s.path.includes("locked")),
    ).toBe(true);
    expect(result.dirs.some((d) => d.path.includes("ok"))).toBe(true);
  });

  it("stops when cancelled", async () => {
    await makeTree({ "a/1.txt": "file", "b/2.txt": "file", "c/3.txt": "file" });
    const ac = new AbortController();
    ac.abort();
    const result = await walk(dir, nodeWalkFs(), { signal: ac.signal });
    expect(result.cancelled).toBe(true);
    expect(result.dirsVisited).toBe(0);
  });

  it("honours the directory budget", async () => {
    const spec: Record<string, "file" | "dir"> = {};
    for (let i = 0; i < 30; i++) spec[`d${i}/f.txt`] = "file";
    await makeTree(spec);
    const result = await walk(dir, nodeWalkFs(), { maxDirs: 5 });
    expect(result.dirsVisited).toBeLessThanOrEqual(6);
    expect(result.skipped.some((s) => s.reason === "budget")).toBe(true);
  });

  it("enforces max depth", async () => {
    await makeTree({ "a/b/c/d/deep.txt": "file" });
    const result = await walk(dir, nodeWalkFs(), { maxDepth: 2 });
    expect(result.skipped.some((s) => s.reason === "depth")).toBe(true);
    expect(result.dirs.some((d) => d.path.includes(path.join("a", "b", "c")))).toBe(false);
  });
});

describe("quickScanLocations", () => {
  it("returns conventional Windows locations for existing drives only", () => {
    const locs = quickScanLocations({
      platform: "win32",
      drives: ["C:\\", "D:\\"],
      env: { ProgramFiles: "C:\\Program Files", USERPROFILE: "C:\\Users\\test" },
    });
    const paths = locs.map((l) => l.path);
    expect(paths).toContain("C:\\Games");
    expect(paths).toContain("D:\\Games");
    expect(paths).toContain("C:\\Program Files\\World of Warcraft");
    // Never a blind system-folder scan.
    expect(paths.every((p) => !/\\Windows\\(System32|WinSxS)/i.test(p))).toBe(true);
  });

  it("includes previously used folders", () => {
    const locs = quickScanLocations({
      platform: "win32",
      drives: ["C:\\"],
      env: {},
      previous: ["D:\\MyWoW"],
    });
    expect(locs.some((l) => l.path === "D:\\MyWoW" && l.source === "previous")).toBe(true);
  });

  it("deduplicates identical paths", () => {
    const locs = quickScanLocations({
      platform: "win32",
      drives: ["C:\\"],
      env: {},
      previous: ["C:\\Games", "C:\\Games\\"],
    });
    const games = locs.filter((l) => l.path.replace(/[\\/]+$/, "") === "C:\\Games");
    expect(games).toHaveLength(1);
  });
});

describe("fingerprintClient", () => {
  it("fingerprints an MPQ-style client", async () => {
    await makeTree({
      "Wow.exe": "file",
      "Data/common.MPQ": "file",
      "Data/Expansion.MPQ": "file",
      "Data/enUS/realmlist.wtf": "file",
    });
    const fp = await fingerprintClient(dir);
    expect(fp.exeName).toBe("Wow.exe");
    expect(fp.exeSha256).toMatch(/^[0-9a-f]{64}$/);
    expect(fp.dataLayout).toBe("mpq");
    expect(fp.locales).toContain("enUS");
    expect(fp.dataEntries).toContain("common.MPQ");
  });

  it("detects CASC layout from .build.info", async () => {
    await makeTree({
      "Wow-64.exe": "file",
      ".build.info": "file",
      "Data/data": "file",
    });
    await fs.writeFile(path.join(dir, ".build.info"), "branch=wow\nVERSION=9.2.7.45163\n", "utf8");
    const fp = await fingerprintClient(dir);
    expect(fp.dataLayout).toBe("casc");
    expect(fp.buildInfo).toBe("9.2.7.45163");
  });

  it("reports none when there is no Data folder", async () => {
    await makeTree({ "random.txt": "file" });
    const fp = await fingerprintClient(dir);
    expect(fp.exeName).toBeNull();
    expect(fp.dataLayout).toBe("none");
  });
});

function detected(over: Partial<DetectedClient>): DetectedClient {
  return {
    expansion: "WotLK",
    client: "3.3.5a",
    confidence: "medium",
    evidence: [],
    problems: [],
    ...over,
  };
}

const fpLike = (over: Partial<Parameters<typeof classifyDetection>[0]["fingerprint"]> = {}) =>
  ({
    exeName: "Wow.exe",
    exeSizeBytes: 100,
    exeSha256: "abc",
    exeFileVersion: null,
    buildInfo: null,
    dataLayout: "mpq",
    dataEntries: [],
    locales: ["enUS"],
    dataBytes: 1000,
    ...over,
  }) as Parameters<typeof classifyDetection>[0]["fingerprint"];

describe("classifyDetection — six statuses", () => {
  it("incomplete-installation when executable or data missing", () => {
    expect(
      classifyDetection({
        detected: detected({
          problems: ["No game executable (Wow.exe) found in the folder root."],
        }),
        fingerprint: fpLike({ exeName: null }),
      }),
    ).toBe("incomplete-installation");
    expect(
      classifyDetection({
        detected: detected({}),
        fingerprint: fpLike({ dataLayout: "none" }),
      }),
    ).toBe("incomplete-installation");
  });

  it("unknown-version when confidence is low", () => {
    expect(
      classifyDetection({
        detected: detected({ client: null, confidence: "low" }),
        fingerprint: fpLike(),
      }),
    ).toBe("unknown-version");
  });

  it("exact-match for high confidence against the target client", () => {
    expect(
      classifyDetection({
        detected: detected({ confidence: "high" }),
        fingerprint: fpLike(),
        requiredClient: "3.3.5a",
      }),
    ).toBe("exact-match");
  });

  it("likely-match for medium confidence against the target client", () => {
    expect(
      classifyDetection({
        detected: detected({ confidence: "medium" }),
        fingerprint: fpLike(),
        requiredClient: "3.3.5a",
      }),
    ).toBe("likely-match");
  });

  it("incompatible when the versions genuinely differ", () => {
    expect(
      classifyDetection({
        detected: detected({ client: "7.3.5", confidence: "high", expansion: "Legion" }),
        fingerprint: fpLike(),
        requiredClient: "3.3.5a",
      }),
    ).toBe("incompatible");
  });

  it("possible-match when evidence can neither confirm nor rule out the target", () => {
    // Medium-confidence 3.3.5a MPQ heuristic vs a different target:
    // matchClient deliberately returns unknown (could be Cata/MoP), so the
    // report must say POSSIBLE rather than claim a match or a mismatch.
    expect(
      classifyDetection({
        detected: detected({ client: "3.3.5a", confidence: "medium", expansion: "WotLK" }),
        fingerprint: fpLike(),
        requiredClient: "10.2.7",
      }),
    ).toBe("possible-match");
  });

  it("every status has a label", () => {
    for (const label of Object.values(STATUS_LABELS)) expect(label).toMatch(/^[A-Z ]+$/);
  });
});

describe("compatibleServersFor", () => {
  const servers = [
    {
      id: "warmane-like",
      name: "WotLK Server",
      status: "active",
      realms: [
        { id: "r1", released: true, client: "3.3.5a" },
        { id: "r2", released: true, client: "3.3.5a" },
        { id: "r3", released: false, client: "3.3.5a" },
      ],
    },
    {
      id: "closed-one",
      name: "Closed Server",
      status: "closed",
      realms: [{ id: "c1", released: true, client: "3.3.5a" }],
    },
    {
      id: "legion-only",
      name: "Legion Server",
      status: "active",
      realms: [{ id: "l1", released: true, client: "7.3.5" }],
    },
  ] as unknown as Server[];

  it("lists active servers with released matching realms only", () => {
    const out = compatibleServersFor(detected({}), servers);
    expect(out).toHaveLength(1);
    expect(out[0]!.serverId).toBe("warmane-like");
    expect(out[0]!.realms).toBe(2); // unreleased realm excluded
  });

  it("returns nothing for unknown clients", () => {
    const out = compatibleServersFor(detected({ client: null, confidence: "low" }), servers);
    expect(out).toEqual([]);
  });
});
