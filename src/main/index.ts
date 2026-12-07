/**
 * Electron main process entry point.
 */
import { app, BrowserWindow, Menu, shell } from "electron";
import fs from "node:fs/promises";
import path from "node:path";
import { CatalogueStore } from "./catalogueStore";
import { registerIpc, startStatsTicker, type IpcDeps } from "./ipc";
import { LibraryStore } from "./library";
import { ClientStore } from "./clientStore";
import { ScanService } from "./scanner";
import { LogStore, SettingsStore } from "./stores";
import { StatsService } from "../shared/stats/service";
import { listDrives } from "../shared/storage/drives";
import type { DownloadProgress, ScanProgressEvent } from "../shared/types";
import { runScreenshots } from "./screenshots";

const isDev = !!process.env.VITE_DEV_SERVER_URL;
const screenshotMode = process.argv.includes("--screenshots");

function bundledCatalogueDir(): string {
  // In production the catalogue ships inside the app (asar); in dev it is
  // the repository's catalogue/ folder.
  return path.join(app.getAppPath(), "catalogue");
}

async function createWindow(deps: IpcDeps): Promise<BrowserWindow> {
  const win = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 1000,
    minHeight: 680,
    show: false,
    backgroundColor: "#0d0f14",
    title: "RealmDeck",
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      spellcheck: false,
      ...(screenshotMode ? { offscreen: true } : {}),
    },
  });

  win.setMenuBarVisibility(false);

  // Never allow the renderer to navigate away or spawn arbitrary windows.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith("https://")) void shell.openExternal(url);
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (event, url) => {
    const allowed =
      url.startsWith("file://") ||
      (!!process.env.VITE_DEV_SERVER_URL && url.startsWith(process.env.VITE_DEV_SERVER_URL));
    if (!allowed) {
      event.preventDefault();
      if (url.startsWith("https://")) void shell.openExternal(url);
    }
  });

  if (isDev && process.env.VITE_DEV_SERVER_URL) {
    await win.loadURL(process.env.VITE_DEV_SERVER_URL + (screenshotMode ? "?screenshots=1" : ""));
  } else {
    await win.loadFile(path.join(__dirname, "..", "renderer", "index.html"), {
      query: screenshotMode ? { screenshots: "1" } : undefined,
    });
  }

  win.once("ready-to-show", () => {
    if (!screenshotMode) win.show();
  });

  void deps;
  return win;
}

async function main(): Promise<void> {
  // Prevent multiple instances from fighting over the same library files.
  if (!app.requestSingleInstanceLock()) {
    app.quit();
    return;
  }

  // Identity protection: the product was renamed from "WoW Private Server
  // Hub" to "RealmDeck", but existing installs keep their library, settings
  // and config backups under the legacy userData folder. Pin it explicitly
  // so a productName change can never orphan user data.
  const legacyUserData = path.join(app.getPath("appData"), "WoW Private Server Hub");
  app.setPath("userData", legacyUserData);

  await app.whenReady();

  if (process.platform === "win32") {
    Menu.setApplicationMenu(null);
  }

  const dataDir = path.join(app.getPath("userData"), "hub");
  await fs.mkdir(dataDir, { recursive: true });

  const logs = new LogStore(dataDir);
  const settings = new SettingsStore(dataDir);
  const catalogue = new CatalogueStore({ bundledDir: bundledCatalogueDir(), dataDir });
  const library = new LibraryStore({ dataDir });
  const stats = new StatsService();
  const clients = new ClientStore(dataDir);
  const scanner = new ScanService({
    getCatalogue: async () => (await catalogue.get()).catalogue,
    getPreviousPaths: async () => {
      const installs = await library.list();
      const registered = await clients.listIncludingIgnored();
      return [...installs.map((i) => i.path), ...registered.map((c) => c.path)];
    },
    platform: process.platform,
    env: process.env,
    listDriveRoots: async () => {
      const drives = await listDrives();
      return drives.map((d) => d.path);
    },
  });

  let windowRef: BrowserWindow | null = null;

  const deps: IpcDeps = {
    catalogue,
    stats,
    library,
    settings,
    logs,
    dataDir,
    bundledDir: bundledCatalogueDir(),
    appVersion: app.getVersion(),
    platform: process.platform,
    emitProgress: (p: DownloadProgress) => {
      if (windowRef && !windowRef.isDestroyed()) {
        windowRef.webContents.send("hub:progress", p);
      }
    },
    clients,
    scanner,
    emitScanProgress: (e) => {
      if (windowRef && !windowRef.isDestroyed()) {
        windowRef.webContents.send("hub:scanProgress", e);
      }
    },
  };

  scanner.on("progress", (e: ScanProgressEvent) => deps.emitScanProgress(e));

  registerIpc(deps);
  const stopTicker = startStatsTicker(deps, () => windowRef);

  const win = await createWindow(deps);
  windowRef = win;
  win.show();
  logs.info(`RealmDeck ${app.getVersion()} started (${isDev ? "dev" : "production"})`);

  // Background catalogue update check (validated before it is ever used).
  void catalogue
    .checkForUpdate()
    .then((r) =>
      logs.info(
        `Catalogue update check: ${r.updateAvailable ? "newer copy available" : "up to date"}${r.error ? ` (${r.error})` : ""}`,
      ),
    )
    .catch(() => undefined);

  if (screenshotMode) {
    try {
      await runScreenshots(win);
    } catch (e) {
      console.error("screenshot capture failed:", e);
    } finally {
      stopTicker();
      app.quit();
    }
    return;
  }

  app.on("second-instance", () => {
    if (win.isMinimized()) win.restore();
    win.focus();
  });

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) void createWindow(deps);
  });

  app.on("window-all-closed", () => {
    stopTicker();
    if (process.platform !== "darwin") app.quit();
  });
}

void main().catch((e) => {
  console.error(e);
  app.quit();
});
