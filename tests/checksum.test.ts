/** SHA-256 helper tests (used for download verification). */
import { describe, expect, it } from "vitest";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { sha256Buffer, sha256File, timingSafeEqualHex } from "../src/shared/util/checksum";

// sha256("abc")
const ABC = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";

describe("checksums", () => {
  it("matches the known SHA-256 vector for 'abc'", () => {
    expect(sha256Buffer("abc")).toBe(ABC);
    expect(sha256Buffer(Buffer.from("abc"))).toBe(ABC);
  });

  it("hashes a file identically to its contents", async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "wsh-sum-"));
    try {
      const file = path.join(dir, "payload.bin");
      await fs.writeFile(file, "abc");
      expect(await sha256File(file)).toBe(ABC);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it("timingSafeEqualHex compares case-insensitively and rejects mismatches", () => {
    expect(timingSafeEqualHex(ABC, ABC.toUpperCase())).toBe(true);
    expect(timingSafeEqualHex(ABC, "0".repeat(64))).toBe(false);
    expect(timingSafeEqualHex(ABC, "short")).toBe(false);
  });

  it("propagates errors for missing files", async () => {
    await expect(sha256File("/definitely/not/a/real/file.bin")).rejects.toThrow();
  });
});
