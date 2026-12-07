/** Recursive folder copy with progress reporting (used by the import wizard). */
import fs from "node:fs/promises";
import path from "node:path";
import type { DownloadProgress } from "../types";

async function walk(dir: string): Promise<{ files: string[]; totalBytes: number }> {
  const files: string[] = [];
  let totalBytes = 0;
  const stack = [dir];
  while (stack.length > 0) {
    const current = stack.pop()!;
    const entries = await fs.readdir(current, { withFileTypes: true });
    for (const e of entries) {
      const full = path.join(current, e.name);
      if (e.isDirectory()) stack.push(full);
      else if (e.isFile()) {
        files.push(full);
        try {
          const stat = await fs.stat(full);
          totalBytes += stat.size;
        } catch {
          /* file vanished mid-walk */
        }
      }
    }
  }
  return { files, totalBytes };
}

export interface CopyResult {
  files: number;
  bytes: number;
}

export async function copyDirWithProgress(
  src: string,
  dest: string,
  jobId: string,
  onProgress?: (p: DownloadProgress) => void,
): Promise<CopyResult> {
  const { files, totalBytes } = await walk(src);
  let bytes = 0;
  let copied = 0;
  let lastEmit = 0;

  const emit = (phase: DownloadProgress["phase"] = "copying") => {
    onProgress?.({
      jobId,
      url: src,
      receivedBytes: bytes,
      totalBytes,
      bytesPerSecond: 0,
      fraction: totalBytes > 0 ? Math.min(1, bytes / totalBytes) : null,
      phase,
    });
  };

  for (const file of files) {
    const rel = path.relative(src, file);
    const target = path.join(dest, rel);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.copyFile(file, target);
    copied += 1;
    try {
      bytes += (await fs.stat(file)).size;
    } catch {
      /* ignore */
    }
    const now = Date.now();
    if (now - lastEmit > 250) {
      lastEmit = now;
      emit();
    }
  }
  emit("done");
  return { files: copied, bytes };
}
