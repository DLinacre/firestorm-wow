/**
 * Bundles the Electron main process and preload script into out/main/.
 * Uses esbuild for a fast, deterministic build.
 */
import { build } from "esbuild";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const outdir = path.join(root, "out", "main");

await mkdir(outdir, { recursive: true });

const shared = {
  bundle: true,
  platform: "node",
  target: "node22",
  format: "cjs",
  sourcemap: false,
  minify: false,
  external: ["electron"],
  logLevel: "info",
};

await build({
  ...shared,
  entryPoints: [path.join(root, "src/main/index.ts")],
  outfile: path.join(outdir, "index.js"),
});

await build({
  ...shared,
  entryPoints: [path.join(root, "src/main/preload.ts")],
  outfile: path.join(outdir, "preload.cjs"),
});

console.log("main process build complete ->", outdir);
