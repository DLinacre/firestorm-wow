/**
 * CI screenshot capture: drives the renderer's registered
 * `window.__wph_screenshot(view)` hook and saves PNGs for the README and
 * the GitHub Release. Only used with the `--screenshots` flag.
 */
import type { BrowserWindow } from "electron";
import fs from "node:fs/promises";
import path from "node:path";

const VIEWS = [
  "dashboard",
  "server",
  "library",
  "compare",
  "settings",
  "troubleshooting",
  "discover",
  "clients",
  "storage",
  "maintenance",
] as const;

export async function runScreenshots(win: BrowserWindow): Promise<void> {
  const outDir = path.join(process.cwd(), "docs", "screenshots");
  await fs.mkdir(outDir, { recursive: true });
  win.setSize(1600, 1000);

  // Give the app time to load the catalogue and fetch live statistics.
  await new Promise((r) => setTimeout(r, 4000));

  for (const view of VIEWS) {
    try {
      const ok = await win.webContents.executeJavaScript(
        `window.__wph_screenshot ? window.__wph_screenshot(${JSON.stringify(view)}) : false`,
      );
      if (!ok) {
        console.warn(`screenshot: view "${view}" was not ready`);
        continue;
      }
      await new Promise((r) => setTimeout(r, 500));
      const image = await win.webContents.capturePage();
      const file = path.join(outDir, `${view}.png`);
      await fs.writeFile(file, image.toPNG());
      // eslint-disable-next-line no-console -- CI build output
      console.log(`screenshot saved: ${file}`);
    } catch (e) {
      console.warn(`screenshot failed for ${view}:`, e);
    }
  }
}
