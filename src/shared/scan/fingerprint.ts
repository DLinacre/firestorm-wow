/**
 * Client fingerprinting: fast identification first (structure + build info),
 * optional deeper hashing in the background with progress.
 *
 * The fingerprint is what lets RealmDeck recognise the same physical client
 * in different places and decide whether two installations are genuinely
 * interchangeable — never by executable name alone.
 */
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";

export type DataLayout = "mpq" | "casc" | "none" | "unknown";

export interface ClientFingerprint {
  /** Executable actually found (Wow.exe, Wow-64.exe, ...). */
  exeName: string | null;
  exeSizeBytes: number | null;
  /** SHA-256 of the executable (small file — always computed when present). */
  exeSha256: string | null;
  /** Windows PE version resource string when readable (best effort). */
  exeFileVersion: string | null;
  /** CASC build string from .build.info, when present. */
  buildInfo: string | null;
  dataLayout: DataLayout;
  /** Top-level Data entries (MPQ names / CASC folders), capped. */
  dataEntries: string[];
  /** Locale folders found under Data (e.g. enUS). */
  locales: string[];
  /** Approximate total size of known game data (sum of Data children). */
  dataBytes: number | null;
}

export interface FingerprintProgress {
  phase: "exe" | "data" | "done";
  files: number;
  bytes: number;
}

const MAX_DATA_ENTRIES = 40;
const EXE_CANDIDATES = ["Wow.exe", "Wow-64.exe", "World of Warcraft.exe", "WowClassic.exe"];

async function exists(p: string): Promise<boolean> {
  try {
    await fs.access(p);
    return true;
  } catch {
    return false;
  }
}

async function sha256File(p: string): Promise<string | null> {
  try {
    const buf = await fs.readFile(p);
    return createHash("sha256").update(buf).digest("hex");
  } catch {
    return null;
  }
}

/** Read a Windows version resource without native deps (best effort). */
async function readExeFileVersion(exePath: string): Promise<string | null> {
  try {
    const fh = await fs.open(exePath, "r");
    try {
      const { size } = await fh.stat();
      if (size < 4096 || size > 80_000_000) return null;
      // Read up to 2 MB — version resources live in the PE header area.
      const len = Math.min(size, 2 * 1024 * 1024);
      const buf = Buffer.alloc(len);
      await fh.read(buf, 0, len, 0);
      // UTF-16LE scan for FileVersion-style "x.y.z.w" strings.
      const text = buf.toString("utf16le");
      const m = text.match(/\b(\d{1,4}\.\d{1,4}\.\d{1,4}\.\d{1,5})\b/);
      return m?.[1] ?? null;
    } finally {
      await fh.close();
    }
  } catch {
    return null;
  }
}

async function readBuildInfo(installDir: string): Promise<string | null> {
  const file = path.join(installDir, ".build.info");
  if (!(await exists(file))) return null;
  try {
    const stat = await fs.stat(file);
    if (stat.size > 1_000_000) return null;
    const content = await fs.readFile(file, "utf8");
    const m = content.match(/\b(\d{1,2}\.\d{1,2}\.\d{1,2}\.\d{3,6})\b/);
    return m?.[1] ?? null;
  } catch {
    return null;
  }
}

/**
 * Fast fingerprint: executable identity + data layout. Does NOT hash the
 * whole game folder (that is `deepHashData` with progress, opt-in).
 */
export async function fingerprintClient(installDir: string): Promise<ClientFingerprint> {
  let exeName: string | null = null;
  for (const cand of EXE_CANDIDATES) {
    if (await exists(path.join(installDir, cand))) {
      exeName = cand;
      break;
    }
  }
  if (!exeName) {
    // Any root .exe as last resort (server launchers).
    try {
      const root = await fs.readdir(installDir);
      exeName = root.find((f) => f.toLowerCase().endsWith(".exe")) ?? null;
    } catch {
      exeName = null;
    }
  }

  let exeSizeBytes: number | null = null;
  let exeSha256: string | null = null;
  let exeFileVersion: string | null = null;
  if (exeName) {
    const exePath = path.join(installDir, exeName);
    try {
      const st = await fs.stat(exePath);
      exeSizeBytes = st.size;
    } catch {
      /* ignore */
    }
    // Executables are small — hashing is cheap and makes the fingerprint strong.
    exeSha256 = await sha256File(exePath);
    exeFileVersion = await readExeFileVersion(exePath);
  }

  const buildInfo = await readBuildInfo(installDir);

  const dataDir = path.join(installDir, "Data");
  let dataLayout: DataLayout = "none";
  let dataEntries: string[] = [];
  let locales: string[] = [];
  let dataBytes: number | null = null;

  if (await exists(dataDir)) {
    try {
      const items = await fs.readdir(dataDir, { withFileTypes: true });
      const names = items.map((i) => i.name);
      const lower = new Set(names.map((n) => n.toLowerCase()));
      const mpq = names.filter((n) => n.toLowerCase().endsWith(".mpq"));
      if (buildInfo || lower.has("data") || lower.has("index")) dataLayout = "casc";
      else if (mpq.length > 0) dataLayout = "mpq";
      else dataLayout = "unknown";

      dataEntries = [...mpq, ...names.filter((n) => !n.toLowerCase().endsWith(".mpq"))]
        .slice(0, MAX_DATA_ENTRIES)
        .sort();

      locales = items
        .filter((i) => i.isDirectory() && /^[a-z]{2}[A-Z]{2}$/.test(i.name))
        .map((i) => i.name)
        .sort();

      // Approximate size: sum Data children (one level, capped) — labelled
      // as an estimate everywhere it is shown.
      let sum = 0;
      let counted = 0;
      for (const item of items) {
        if (counted >= 200) break;
        try {
          const st = await fs.stat(path.join(dataDir, item.name));
          if (st.isFile()) sum += st.size;
          counted += 1;
        } catch {
          /* skip */
        }
      }
      dataBytes = sum > 0 ? sum : null;
    } catch {
      dataLayout = "unknown";
    }
  }

  return {
    exeName,
    exeSizeBytes,
    exeSha256,
    exeFileVersion,
    buildInfo,
    dataLayout,
    dataEntries,
    locales,
    dataBytes,
  };
}

/**
 * Optional deep hash of the Data folder with progress — used by
 * "verify files". Streams files so large clients never exhaust memory.
 */
export async function deepHashData(
  installDir: string,
  onProgress?: (p: FingerprintProgress) => void,
  signal?: AbortSignal,
): Promise<{ sha256: string; files: number; bytes: number } | null> {
  const dataDir = path.join(installDir, "Data");
  if (!(await exists(dataDir))) return null;
  const hash = createHash("sha256");
  let files = 0;
  let bytes = 0;

  const walkDir = async (dir: string, depth: number): Promise<void> => {
    if (signal?.aborted) return;
    if (depth > 4) return;
    let items: import("node:fs").Dirent[];
    try {
      items = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    items.sort((a, b) => a.name.localeCompare(b.name));
    for (const item of items) {
      if (signal?.aborted) return;
      const full = path.join(dir, item.name);
      if (item.isSymbolicLink()) continue;
      if (item.isDirectory()) {
        await walkDir(full, depth + 1);
      } else if (item.isFile()) {
        try {
          const fh = await fs.open(full, "r");
          try {
            const st = await fh.stat();
            const buf = Buffer.alloc(Math.min(st.size, 1 << 20));
            let offset = 0;
            while (offset < st.size) {
              if (signal?.aborted) return;
              const { bytesRead } = await fh.read(buf, 0, buf.length, offset);
              if (bytesRead <= 0) break;
              hash.update(buf.subarray(0, bytesRead));
              offset += bytesRead;
              bytes += bytesRead;
            }
          } finally {
            await fh.close();
          }
          files += 1;
          if (files % 25 === 0) onProgress?.({ phase: "data", files, bytes });
        } catch {
          /* unreadable file — fold its name in so the hash still differs */
          hash.update(`\x00unreadable:${full}\x00`);
        }
      }
    }
  };

  await walkDir(dataDir, 0);
  onProgress?.({ phase: "done", files, bytes });
  if (signal?.aborted) return null;
  return { sha256: hash.digest("hex"), files, bytes };
}
