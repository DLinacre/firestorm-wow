// @ts-check
import { defineConfig } from "astro/config";

// Static promotional + documentation site. Free static hosting (Vercel),
// no backend, no database — the catalogue JSON is inlined at build time.
export default defineConfig({
  site: "https://realmdeck.vercel.app",
  output: "static",
  trailingSlash: "ignore",
  build: {
    // Directory output (/docs/index.html) so extensionless URLs resolve on
    // any static host, including Vercel's default static handling.
    format: "directory",
  },
});
