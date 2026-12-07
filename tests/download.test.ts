/**
 * Download manager tests: resume, checksum verification, allowlisting and
 * cancellation — all against an injected fetch (no real network needed).
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { downloadFile } from "../src/main/downloads";
import { sha256Buffer } from "../src/shared/util/checksum";
import type { DownloadProgress } from "../src/shared/types";

const URL_UNDER_TEST = "https://cdn.example.com/client.zip";

function streamOf(...chunks: Uint8Array[]): ReadableStream<Uint8Array> {
  let i = 0;
  return new ReadableStream({
    pull(controller) {
      if (i < chunks.length) controller.enqueue(chunks[i++]!);
      else controller.close();
    },
  });
}

function bytes(s: string): Uint8Array {
  return new TextEncoder().encode(s);
}

function fakeFetch(res: Response): typeof fetch {
  return (async () => res) as unknown as typeof fetch;
}

describe("downloadFile", () => {
  let dir: string;
  let events: DownloadProgress[];

  beforeEach(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), "wsh-dl-"));
    events = [];
  });

  afterEach(async () => {
    await fs.rm(dir, { recursive: true, force: true });
  });

  it("downloads, verifies the checksum and reports progress", async () => {
    const payload = "A".repeat(5000) + "B".repeat(5000);
    const expected = sha256Buffer(payload);

    const outcome = await downloadFile({
      url: URL_UNDER_TEST,
      destDir: dir,
      jobId: "job-1",
      expectedSha256: expected,
      allowUrls: new Set([URL_UNDER_TEST]),
      onProgress: (p) => events.push(p),
      fetchImpl: fakeFetch(
        new Response(streamOf(bytes(payload)), {
          status: 200,
          headers: { "content-length": String(payload.length), "accept-ranges": "bytes" },
        }),
      ),
    });

    expect(outcome.verified).toBe(true);
    expect(outcome.bytes).toBe(payload.length);
    expect(outcome.sha256).toBe(expected);
    expect(outcome.filePath).toBe(path.join(dir, "client.zip"));

    const written = await fs.readFile(outcome.filePath, "utf8");
    expect(written).toBe(payload);

    const phases = events.map((e) => e.phase);
    expect(phases).toContain("downloading");
    expect(phases).toContain("verifying");
    expect(phases[phases.length - 1]).toBe("done");
    expect(events.every((e) => e.jobId === "job-1")).toBe(true);
  });

  it("refuses URLs that are not on the catalogue allowlist", async () => {
    await expect(
      downloadFile({
        url: URL_UNDER_TEST,
        destDir: dir,
        jobId: "job-2",
        allowUrls: new Set(["https://cdn.example.com/other.zip"]),
        onProgress: () => undefined,
        fetchImpl: fakeFetch(new Response("nope", { status: 200 })),
      }),
    ).rejects.toThrow(/allowlist|catalogue/i);
  });

  it("rejects unsafe (non-https / loopback) URLs outright", async () => {
    await expect(
      downloadFile({
        url: "http://cdn.example.com/client.zip",
        destDir: dir,
        jobId: "job-3",
        onProgress: () => undefined,
        fetchImpl: fakeFetch(new Response("x")),
      }),
    ).rejects.toThrow(/unsafe/i);
  });

  it("deletes the file when the SHA-256 does not match", async () => {
    const payload = "corrupted payload";
    await expect(
      downloadFile({
        url: URL_UNDER_TEST,
        destDir: dir,
        jobId: "job-4",
        expectedSha256: "0".repeat(64),
        onProgress: (p) => events.push(p),
        fetchImpl: fakeFetch(
          new Response(streamOf(bytes(payload)), {
            status: 200,
            headers: { "content-length": String(payload.length) },
          }),
        ),
      }),
    ).rejects.toThrow(/checksum mismatch/i);

    await expect(fs.stat(path.join(dir, "client.zip"))).rejects.toThrow();
    await expect(fs.stat(path.join(dir, "client.zip.part"))).rejects.toThrow();
    expect(events.some((e) => e.phase === "error")).toBe(true);
  });

  it("resumes an interrupted download and still verifies the full file", async () => {
    const full = "X".repeat(4000) + "Y".repeat(4000);
    const half = full.slice(0, 4000);
    const rest = full.slice(4000);
    const expected = sha256Buffer(full);

    // Simulate an interrupted download: the .part file holds the first half.
    await fs.writeFile(path.join(dir, "client.zip.part"), half, "utf8");

    let seenRange: string | null = null;
    const fetchImpl = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      const headers = new Headers(init?.headers);
      seenRange = headers.get("range");
      const status = seenRange ? 206 : 200;
      const body = seenRange ? rest : full;
      return new Response(streamOf(bytes(body)), {
        status,
        headers: { "content-length": String(body.length), "accept-ranges": "bytes" },
      });
    }) as unknown as typeof fetch;

    const outcome = await downloadFile({
      url: URL_UNDER_TEST,
      destDir: dir,
      jobId: "job-5",
      expectedSha256: expected,
      allowUrls: new Set([URL_UNDER_TEST]),
      onProgress: (p) => events.push(p),
      fetchImpl,
    });

    expect(seenRange).toBe("bytes=4000-");
    expect(outcome.verified).toBe(true);
    expect(outcome.bytes).toBe(full.length);
    expect(outcome.sha256).toBe(expected);
    const written = await fs.readFile(outcome.filePath, "utf8");
    expect(written).toBe(full);
  });

  it("restarts cleanly when the server ignores the range request", async () => {
    const full = "fresh-content-after-restart";
    await fs.writeFile(path.join(dir, "client.zip.part"), "stale-partial", "utf8");

    const fetchImpl = (async () =>
      new Response(streamOf(bytes(full)), {
        status: 200, // server ignores Range
        headers: { "content-length": String(full.length) },
      })) as unknown as typeof fetch;

    const outcome = await downloadFile({
      url: URL_UNDER_TEST,
      destDir: dir,
      jobId: "job-6",
      allowUrls: new Set([URL_UNDER_TEST]),
      onProgress: (p) => events.push(p),
      fetchImpl,
    });

    const written = await fs.readFile(outcome.filePath, "utf8");
    expect(written).toBe(full); // stale partial data must not leak into the result
  });

  it("propagates HTTP errors without leaving a finished file", async () => {
    await expect(
      downloadFile({
        url: URL_UNDER_TEST,
        destDir: dir,
        jobId: "job-7",
        onProgress: () => undefined,
        fetchImpl: fakeFetch(new Response("missing", { status: 404 })),
      }),
    ).rejects.toThrow(/HTTP 404/);
    await expect(fs.stat(path.join(dir, "client.zip"))).rejects.toThrow();
  });

  it("cancels via AbortSignal", async () => {
    const fetchImpl = (async (_input: RequestInfo | URL, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        const signal = init?.signal;
        const abort = () => reject(new DOMException("aborted", "AbortError"));
        if (signal?.aborted) abort();
        else signal?.addEventListener("abort", abort, { once: true });
      })) as unknown as typeof fetch;

    const controller = new AbortController();
    const pending = downloadFile({
      url: URL_UNDER_TEST,
      destDir: dir,
      jobId: "job-8",
      onProgress: () => undefined,
      fetchImpl,
      signal: controller.signal,
    });
    controller.abort();
    await expect(pending).rejects.toThrow(/abort/i);
    await expect(fs.stat(path.join(dir, "client.zip"))).rejects.toThrow();
  });
});
