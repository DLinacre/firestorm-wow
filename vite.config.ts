import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createDevApiPlugin } from "./src/dev/apiPlugin";

const rootDir = path.dirname(fileURLToPath(import.meta.url));

/**
 * Dev-only API plugin: in browser development the renderer has no Electron
 * main process, so catalogue + live statistics are served from this dev
 * server using the exact same shared adapter code the desktop app uses.
 * Production builds never include this middleware.
 */
function devApi() {
  return createDevApiPlugin(path.join(rootDir, "catalogue"));
}

export default defineConfig({
  root: path.join(rootDir, "src/renderer"),
  base: "./",
  plugins: [react(), devApi()],
  resolve: {
    alias: {
      "@shared": path.join(rootDir, "src/shared"),
      "@renderer": path.join(rootDir, "src/renderer"),
    },
  },
  server: {
    host: "0.0.0.0",
    port: 5173,
    strictPort: false,
    // The Arena preview proxies through a per-sandbox hostname; the dev
    // server must accept it (this server is never exposed publicly).
    allowedHosts: true,
  },
  build: {
    outDir: path.join(rootDir, "out/renderer"),
    emptyOutDir: true,
    target: "es2022",
    sourcemap: false,
  },
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    root: rootDir,
  },
});
