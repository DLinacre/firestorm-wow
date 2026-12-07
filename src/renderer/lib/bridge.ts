/**
 * Renderer-side API access.
 *
 * In the desktop app this delegates to the Electron preload bridge. During
 * plain-browser development it falls back to the dev server's /api routes,
 * which run the same shared code. Features that genuinely need the desktop
 * process return an honest `desktop-only` error — never fake data.
 */
import type {
  BridgeResult,
  DownloadProgress,
  HubBridge,
  InstallEntry,
  ServerStats,
  SettingsValues,
} from "@shared/types";

declare global {
  interface Window {
    wph?: HubBridge;
    /** Registered by the app in screenshot/CI mode. */
    __wph_screenshot?: (view: string) => Promise<boolean>;
  }
}

function desktopOnly<T>(): Promise<BridgeResult<T>> {
  return Promise.resolve({
    ok: false,
    code: "desktop-only",
    error: "This feature is only available in the desktop application.",
  });
}

async function post<T>(url: string, body?: unknown): Promise<BridgeResult<T>> {
  try {
    const res = await fetch(url, {
      method: body === undefined ? "GET" : "POST",
      headers: body === undefined ? undefined : { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return (await res.json()) as BridgeResult<T>;
  } catch (e) {
    return { ok: false, code: "io", error: e instanceof Error ? e.message : String(e) };
  }
}

const devBridge: HubBridge = {
  getCatalogue: () => post("api/catalogue"),
  checkCatalogueUpdate: () => Promise.resolve({ ok: true, value: { updateAvailable: false } }),
  refreshStats: (serverIds?: string[]) => post("api/stats", { serverIds, force: true }),
  listInstalls: (): Promise<BridgeResult<InstallEntry[]>> => desktopOnly(),
  chooseFolder: (): Promise<BridgeResult<string | null>> => desktopOnly(),
  detectClient: () => desktopOnly(),
  checkDiskSpace: () => desktopOnly(),
  startDownload: () => desktopOnly(),
  cancelDownload: () => desktopOnly(),
  headSize: () => desktopOnly(),
  extractZip: () => desktopOnly(),
  defaultInstallRoot: (): Promise<BridgeResult<string>> =>
    Promise.resolve({ ok: true, value: "C:\\Games\\WoW Private Servers" }),
  getAppInfo: (): Promise<BridgeResult<{ version: string; platform: string; dataDir: string }>> =>
    Promise.resolve({ ok: true, value: { version: "dev", platform: "browser", dataDir: "—" } }),
  addInstall: (): Promise<BridgeResult<{ entry: InstallEntry; messages: string[] }>> =>
    desktopOnly(),
  removeInstall: () => desktopOnly(),
  repairInstall: () => desktopOnly(),
  checkInstall: () => desktopOnly(),
  setRealm: () => desktopOnly(),
  launchInstall: () => desktopOnly(),
  openPath: () => desktopOnly(),
  openExternal: (url: string) => {
    if (url.startsWith("https://")) window.open(url, "_blank", "noopener,noreferrer");
    return Promise.resolve({ ok: true, value: null });
  },
  getSettings: (): Promise<BridgeResult<SettingsValues>> =>
    Promise.resolve({
      ok: true,
      value: { defaultInstallRoot: null, statsRefreshSeconds: 120, showClosedServers: true },
    }),
  setSettings: () => desktopOnly(),
  getLogs: () => desktopOnly(),
  /* RealmDeck v2 — desktop-only (filesystem access). */
  listDrives: () => desktopOnly(),
  startScan: () => desktopOnly(),
  cancelScan: () => desktopOnly(),
  onScanProgress: () => () => undefined,
  detectReport: () => desktopOnly(),
  registerClient: () => desktopOnly(),
  listClients: () => desktopOnly(),
  ignoreClient: () => desktopOnly(),
  removeClient: () => desktopOnly(),
  planSpace: () => desktopOnly(),
  maintenanceReport: () => desktopOnly(),
  startupHealth: () => Promise.resolve({ ok: true, value: [] }),
  cleanupPreview: () => desktopOnly(),
  runCleanup: () => desktopOnly(),
  onDownloadProgress: (_cb: (p: DownloadProgress) => void) => () => undefined,
  onStats: (_cb: (stats: Record<string, ServerStats>) => void) => () => undefined,
};

export const bridge: HubBridge =
  typeof window !== "undefined" && window.wph ? window.wph : devBridge;
export const isDesktop = bridge !== devBridge;
