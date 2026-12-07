/**
 * Download manager: resumable HTTPS downloads with progress reporting,
 * cancellation, optional SHA-256 verification and URL allowlisting.
 */
import { createReadStream, createWriteStream } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import { createHash } from "node:crypto";
import type { DownloadProgress } from "../shared/types";
import { assertSafeHttpsUrl } from "../shared/util/urls";

export interface DownloadOptions {
  url: string;
  destDir: string;
  jobId: string;
  /** When provided, the file must match this digest after download. */
  expectedSha256?: string;
  /** Only these exact URLs may be downloaded (catalogue allowlist). */
  allowUrls?: Set<string> | null;
  onProgress: (p: DownloadProgress) => void;
  signal?: AbortSignal;
  /** Injectable for tests. */
  fetchImpl?: typeof fetch;
  /** Injectable for tests. */
  now?: () => number;
}

export interface DownloadOutcome {
  filePath: string;
  bytes: number;
  sha256: string | null;
  verified: boolean;
}

const SPEED_WINDOW_MS = 3000;

function isRangeSupported(res: Response): boolean {
  return (res.headers.get("accept-ranges") ?? "").toLowerCase().includes("bytes");
}

export async function downloadFile(opts: DownloadOptions): Promise<DownloadOutcome> {
  const { url, destDir, jobId, expectedSha256, allowUrls, onProgress, signal } = opts;
  const doFetch = opts.fetchImpl ?? fetch;
  const now = opts.now ?? Date.now;

  assertSafeHttpsUrl(url);
  if (allowUrls && !allowUrls.has(url)) {
    throw new Error("Download URL is not part of the server catalogue");
  }

  await fs.mkdir(destDir, { recursive: true });
  const urlObj = new URL(url);
  const baseName = path.basename(urlObj.pathname) || "download.bin";
  const safeName = baseName.replace(/[<>:"/\\|?*]/g, "_");
  const finalPath = path.join(destDir, safeName);
  const partPath = finalPath + ".part";

  let received = 0;
  try {
    const stat = await fs.stat(partPath);
    received = stat.size;
  } catch {
    received = 0;
  }

  const headers: Record<string, string> = {
    "user-agent": "WoW-Private-Server-Hub/1.0 (+https://github.com/DLinacre/firestorm-wow)",
  };
  if (received > 0) headers.range = `bytes=${received}-`;

  const res = await doFetch(url, { headers, signal, redirect: "follow" });

  if (res.status === 416) {
    // Range not satisfiable — the .part file is already complete or corrupt;
    // start over.
    await fs.rm(partPath, { force: true });
    return downloadFile({ ...opts, allowUrls });
  }
  if (!res.ok) {
    throw new Error(`Download failed: HTTP ${res.status}`);
  }

  const resumed = res.status === 206;
  if (resumed && received > 0 && !isRangeSupported(res)) {
    // Server ignored our range — restart cleanly.
    await fs.rm(partPath, { force: true });
    received = 0;
  } else if (received > 0 && res.status === 200) {
    await fs.rm(partPath, { force: true });
    received = 0;
  }

  const contentLength = res.headers.get("content-length");
  const totalFromServer = contentLength ? Number.parseInt(contentLength, 10) : null;
  const totalBytes =
    totalFromServer === null || Number.isNaN(totalFromServer)
      ? null
      : resumed
        ? received + totalFromServer
        : totalFromServer;

  if (!res.body) throw new Error("Download failed: empty response body");

  const append = resumed && received > 0;
  const hash = createHash("sha256");
  if (append) {
    // Seed the digest with the bytes already on disk so a resumed download
    // still verifies against the full file's SHA-256.
    const existing = createReadStream(partPath);
    for await (const chunk of existing) hash.update(chunk as Buffer);
  }
  const fileStream = createWriteStream(partPath, { flags: append ? "a" : "w" });
  const samples: Array<{ t: number; bytes: number }> = [{ t: now(), bytes: received }];
  let lastEmit = 0;

  const emit = (phase: DownloadProgress["phase"], error?: string) => {
    const t = now();
    const window = samples.filter((s) => t - s.t <= SPEED_WINDOW_MS);
    const first = window[0] ?? samples[0]!;
    const elapsed = Math.max(1, t - first.t);
    const bytesPerSecond = Math.round(((received - first.bytes) * 1000) / elapsed);
    const fraction = totalBytes && totalBytes > 0 ? Math.min(1, received / totalBytes) : null;
    onProgress({
      jobId,
      url,
      receivedBytes: received,
      totalBytes,
      bytesPerSecond: Math.max(0, bytesPerSecond),
      fraction,
      phase,
      error,
    });
  };

  const reader = res.body.getReader();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (signal?.aborted) {
        await reader.cancel().catch(() => undefined);
        throw new DOMException("cancelled", "AbortError");
      }
      if (value) {
        received += value.length;
        hash.update(value);
        samples.push({ t: now(), bytes: received });
        while (samples.length > 2 && now() - samples[0]!.t > SPEED_WINDOW_MS * 2) samples.shift();
        if (!fileStream.write(value)) {
          // Respect backpressure so multi-GB downloads never balloon memory.
          await new Promise<void>((resolve) => fileStream.once("drain", resolve));
        }
        const t = now();
        if (t - lastEmit > 250) {
          lastEmit = t;
          emit("downloading");
        }
      }
    }
  } finally {
    await new Promise<void>((resolve, reject) => {
      fileStream.end((err?: Error | null) => (err ? reject(err) : resolve()));
    });
  }

  if (signal?.aborted) {
    throw new DOMException("cancelled", "AbortError");
  }

  const digest = hash.digest("hex");
  emit("verifying");

  let verified = false;
  if (expectedSha256) {
    if (digest.toLowerCase() !== expectedSha256.toLowerCase()) {
      await fs.rm(partPath, { force: true }).catch(() => undefined);
      const err = new Error(
        `Checksum mismatch — the downloaded file does not match the expected SHA-256. The file was deleted; please retry.`,
      );
      emit("error", err.message);
      throw err;
    }
    verified = true;
  }

  await fs.rename(partPath, finalPath);
  emit("done");
  return { filePath: finalPath, bytes: received, sha256: digest, verified };
}

/** Convenience wrapper used by tests to drive the pipeline directly. */
export async function writeStreamToFile(
  stream: NodeJS.ReadableStream,
  filePath: string,
): Promise<void> {
  await pipeline(stream, createWriteStream(filePath));
}
