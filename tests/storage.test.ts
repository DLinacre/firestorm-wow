/**
 * Storage: drive maths, installation space calculator (incl. different
 * download/destination drives), drive recommendation, and cleanup previews
 * with protected-path rules.
 */
import { describe, expect, it } from "vitest";
import {
  planSpace,
  recommendDrive,
  formatBytes,
  usedBytes,
  usedPercent,
  type DriveInfo,
} from "../src/shared/storage/space";
import {
  buildCleanupPlan,
  recoverySummary,
  type CleanupCandidate,
} from "../src/shared/storage/cleanup";
import { listDrives } from "../src/shared/storage/drives";

const GiB = 1024 ** 3;

function drive(over: Partial<DriveInfo>): DriveInfo {
  return {
    path: "D:\\",
    letter: "D",
    label: "Games",
    fileSystem: "NTFS",
    totalBytes: 1000 * GiB,
    freeBytes: 380 * GiB,
    kind: "fixed",
    system: false,
    ...over,
  };
}

describe("drive maths", () => {
  it("computes used space and percentage from real numbers", () => {
    const d = drive({ totalBytes: 1000 * GiB, freeBytes: 380 * GiB });
    expect(usedBytes(d)).toBe(620 * GiB);
    expect(usedPercent(d)).toBe(62);
  });

  it("lists drives from an injected probe (no phantoms)", async () => {
    const drives = await listDrives({
      platform: "win32",
      probe: (p) =>
        p.startsWith("C:") || p.startsWith("D:")
          ? { totalBytes: 500 * GiB, freeBytes: 100 * GiB }
          : null,
    });
    expect(drives.map((d) => d.letter)).toEqual(["C", "D"]);
    expect(drives[0]!.system).toBe(true);
    expect(drives[1]!.system).toBe(false);
  });
});

describe("planSpace", () => {
  it("accepts a comfortable install and reports remaining space", () => {
    const plan = planSpace({
      downloadBytes: 8 * GiB,
      extractedBytes: 19 * GiB,
      destFreeBytes: 65 * GiB,
      downloadDriveFreeBytes: 65 * GiB,
    });
    expect(plan.ok).toBe(true);
    // same drive: 65 - 19 - 8 = 38 GiB remaining
    expect(plan.remainingBytes).toBe(38 * GiB);
    expect(plan.shortfallBytes).toBe(0);
  });

  it("fails with a shortfall when the destination is too small", () => {
    const plan = planSpace({
      downloadBytes: 8 * GiB,
      extractedBytes: 19 * GiB,
      destFreeBytes: 10 * GiB,
      downloadDriveFreeBytes: 100 * GiB,
    });
    expect(plan.ok).toBe(false);
    expect(plan.shortfallBytes).toBe(9 * GiB);
    expect(plan.warnings.join(" ")).toMatch(/Destination drive needs/);
  });

  it("charges temp space to a different download drive", () => {
    const plan = planSpace({
      downloadBytes: 8 * GiB,
      extractedBytes: 19 * GiB,
      destFreeBytes: 30 * GiB,
      downloadDriveFreeBytes: 5 * GiB, // not enough for the 8 GiB archive
    });
    expect(plan.ok).toBe(false);
    expect(plan.downloadShortfallBytes).toBe(3 * GiB);
    expect(plan.shortfallBytes).toBe(0);
    // Different drives: remaining counts only the destination charge.
    expect(plan.remainingBytes).toBe(11 * GiB);
    expect(plan.warnings.join(" ")).toMatch(/Download\/temp drive needs/);
  });

  it("accounts for an extra independent copy", () => {
    const plan = planSpace({
      downloadBytes: null,
      extractedBytes: 19 * GiB,
      copyBytes: 19 * GiB,
      destFreeBytes: 30 * GiB,
      downloadDriveFreeBytes: 50 * GiB,
    });
    expect(plan.ok).toBe(false);
    expect(plan.shortfallBytes).toBe(8 * GiB);
    expect(plan.warnings.join(" ")).toMatch(/unknown/i);
  });

  it("warns honestly when sizes are unknown", () => {
    const plan = planSpace({
      downloadBytes: null,
      extractedBytes: null,
      destFreeBytes: 100 * GiB,
      downloadDriveFreeBytes: 100 * GiB,
    });
    expect(plan.warnings.length).toBe(2);
    expect(plan.ok).toBe(true); // nothing proven to fail — but warned
  });
});

describe("recommendDrive", () => {
  it("picks the drive with most free space that fits", () => {
    const drives = [
      drive({ letter: "C", path: "C:\\", freeBytes: 20 * GiB, system: true }),
      drive({ letter: "D", path: "D:\\", freeBytes: 380 * GiB }),
      drive({ letter: "E", path: "E:\\", freeBytes: 5 * GiB }),
    ];
    expect(recommendDrive(drives, 30 * GiB)?.letter).toBe("D");
    expect(recommendDrive(drives, 500 * GiB)).toBeNull();
  });
});

describe("formatBytes", () => {
  it("formats sensibly", () => {
    expect(formatBytes(0)).toBe("0 B");
    expect(formatBytes(1536)).toBe("1.5 KB");
    expect(formatBytes(6.5 * GiB)).toBe("6.5 GB");
    expect(formatBytes(-1)).toBe("unknown");
  });
});

describe("buildCleanupPlan", () => {
  const now = 1_000_000_000_000;
  const candidate = (over: Partial<CleanupCandidate>): CleanupCandidate => ({
    path: "C:\\cache\\file.part",
    bytes: 1000,
    kind: "failed-partial",
    reason: "interrupted",
    lastUsedAt: now - 48 * 3600_000,
    ...over,
  });

  it("selects eligible items and reports recovery", () => {
    const plan = buildCleanupPlan(
      [
        candidate({ path: "C:\\cache\\a.part", bytes: 2 * GiB }),
        candidate({
          path: "C:\\cache\\b.log",
          kind: "expired-log",
          bytes: 1024,
          lastUsedAt: now - 30 * 24 * 3600_000,
        }),
      ],
      {},
      now,
    );
    expect(plan.items).toHaveLength(2);
    expect(plan.selectedBytes).toBe(2 * GiB + 1024);
    expect(recoverySummary(plan)).toMatch(/^Potential space recovery: /);
  });

  it("never touches protected paths (installs, originals, documents)", () => {
    const plan = buildCleanupPlan(
      [
        candidate({ path: "D:\\Games\\WoW Private Servers\\install.part", bytes: 999 }),
        candidate({ path: "C:\\Users\\me\\Documents\\file.part", bytes: 999 }),
        candidate({ path: "D:\\cache\\ok.part", bytes: 10 }),
      ],
      { protectedPaths: ["D:\\Games\\WoW Private Servers", "C:\\Users\\me\\Documents"] },
      now,
    );
    expect(plan.items.map((i) => i.path)).toEqual(["D:\\cache\\ok.part"]);
  });

  it("keeps archives that an install still references", () => {
    const plan = buildCleanupPlan(
      [
        candidate({
          path: "C:\\cache\\used.zip",
          kind: "unused-archive",
          bytes: 100,
          lastUsedAt: now - 30 * 24 * 3600_000,
        }),
        candidate({
          path: "C:\\cache\\free.zip",
          kind: "unused-archive",
          bytes: 100,
          lastUsedAt: now - 30 * 24 * 3600_000,
        }),
      ],
      { referencedPaths: new Set(["C:\\cache\\used.zip"]) },
      now,
    );
    expect(plan.items.map((i) => i.path)).toEqual(["C:\\cache\\free.zip"]);
  });

  it("respects age policy for partials", () => {
    const fresh = candidate({ path: "C:\\cache\\fresh.part", lastUsedAt: now - 1000 });
    const plan = buildCleanupPlan([fresh], {}, now);
    expect(plan.items).toHaveLength(0);
  });

  it("duplicate archives are eligible regardless of age", () => {
    const dup = candidate({
      path: "C:\\cache\\dup.zip",
      kind: "duplicate-archive",
      lastUsedAt: now,
      bytes: 5 * GiB,
    });
    const plan = buildCleanupPlan([dup], {}, now);
    expect(plan.items).toHaveLength(1);
    expect(plan.selectedBytes).toBe(5 * GiB);
  });
});
