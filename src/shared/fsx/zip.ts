/**
 * Safe zip extraction with zip-slip protection.
 *
 * Every entry name is validated (no absolute paths, no drive letters, no
 * `..` segments) and the resolved target must stay inside the destination
 * folder. Symlink entries are rejected outright.
 */
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import yauzl from "yauzl";
import { isSafeArchiveEntry, isInside } from "../gameconfig/paths";

export interface ExtractProgress {
  extractedEntries: number;
  extractedBytes: number;
  totalEntries: number | null;
}

export interface ExtractResult {
  entries: number;
  bytes: number;
}

function openZip(zipPath: string): Promise<yauzl.ZipFile> {
  return new Promise((resolve, reject) => {
    yauzl.open(zipPath, { lazyEntries: true, autoClose: true }, (err, zip) => {
      if (err || !zip) reject(err ?? new Error("Could not open zip"));
      else resolve(zip);
    });
  });
}

/**
 * Extract `zipPath` into `destDir`. Throws on the first unsafe entry so a
 * malicious archive can never write outside the destination.
 */
export async function extractZipSafe(
  zipPath: string,
  destDir: string,
  onProgress?: (p: ExtractProgress) => void,
): Promise<ExtractResult> {
  await fsp.mkdir(destDir, { recursive: true });
  const zip = await openZip(zipPath);
  let entries = 0;
  let bytes = 0;
  let totalEntries: number | null = null;

  return new Promise<ExtractResult>((resolve, reject) => {
    let settled = false;
    const fail = (e: Error) => {
      if (settled) return;
      settled = true;
      zip.close();
      reject(e);
    };

    zip.on("error", fail);
    zip.on("end", () => {
      if (settled) return;
      settled = true;
      resolve({ entries, bytes });
    });
    zip.on("entry", (entry: yauzl.Entry) => {
      if (settled) return;
      const name = entry.fileName;
      // Zip-slip and unsafe-name guards.
      if (!isSafeArchiveEntry(name)) {
        return fail(new Error(`Archive contains an unsafe path: ${name}`));
      }
      if (((entry.externalFileAttributes >>> 16) & 0o170000) === 0o120000) {
        return fail(new Error(`Archive contains a symlink entry: ${name}`));
      }
      const target = path.resolve(destDir, name.replace(/\\/g, "/"));
      if (target !== path.resolve(destDir) && !isInside(destDir, target)) {
        return fail(new Error(`Archive entry escapes the destination: ${name}`));
      }

      if (/\/$/.test(name)) {
        fsp
          .mkdir(target, { recursive: true })
          .then(() => zip.readEntry())
          .catch(fail);
        return;
      }

      zip.openReadStream(entry, (err, stream) => {
        if (err || !stream) return fail(err ?? new Error(`Could not read ${name}`));
        fsp
          .mkdir(path.dirname(target), { recursive: true })
          .then(
            () =>
              new Promise<void>((res, rej) => {
                const out = fs.createWriteStream(target);
                stream.on("data", (chunk: Buffer) => {
                  bytes += chunk.length;
                  onProgress?.({ extractedEntries: entries, extractedBytes: bytes, totalEntries });
                });
                stream.on("error", rej);
                out.on("error", rej);
                out.on("close", () => res());
                stream.pipe(out);
              }),
          )
          .then(() => {
            entries += 1;
            onProgress?.({ extractedEntries: entries, extractedBytes: bytes, totalEntries });
            if (!settled) zip.readEntry();
          })
          .catch(fail);
      });
    });

    zip.readEntry();
    // totalEntries is unknown until the central directory is read; yauzl
    // exposes it lazily, so probe it opportunistically.
    totalEntries = (zip as unknown as { entryCount?: number }).entryCount ?? null;
  });
}
