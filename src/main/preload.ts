/**
 * Preload: the only bridge between the sandboxed renderer and the main
 * process. Exposes a minimal, typed API — no raw ipcRenderer access.
 */
import { contextBridge, ipcRenderer } from "electron";
import type { BridgeResult, DownloadProgress, HubBridge, ServerStats } from "../shared/types";

function invoke<T>(channel: string, ...args: unknown[]): Promise<BridgeResult<T>> {
  return ipcRenderer.invoke(channel, ...args) as Promise<BridgeResult<T>>;
}

const bridge: HubBridge = {
  getCatalogue: () => invoke("hub:getCatalogue"),
  checkCatalogueUpdate: () => invoke("hub:checkCatalogueUpdate"),
  refreshStats: (serverIds?: string[]) => invoke("hub:refreshStats", serverIds),
  listInstalls: () => invoke("hub:listInstalls"),
  chooseFolder: (title: string) => invoke("hub:chooseFolder", title),
  detectClient: (folder: string) => invoke("hub:detectClient", folder),
  checkDiskSpace: (folder: string) => invoke("hub:checkDiskSpace", folder),
  startDownload: (url: string, destDir: string, expectedSha256?: string) =>
    invoke("hub:startDownload", url, destDir, expectedSha256),
  cancelDownload: (jobId: string) => invoke("hub:cancelDownload", jobId),
  headSize: (url: string) => invoke("hub:headSize", url),
  extractZip: (zipPath: string, destDir: string) => invoke("hub:extractZip", zipPath, destDir),
  defaultInstallRoot: () => invoke("hub:defaultInstallRoot"),
  getAppInfo: () => invoke("hub:getAppInfo"),
  addInstall: (params) => invoke("hub:addInstall", params),
  removeInstall: (id: string, deleteFiles: boolean) => invoke("hub:removeInstall", id, deleteFiles),
  repairInstall: (id: string) => invoke("hub:repairInstall", id),
  checkInstall: (id: string) => invoke("hub:checkInstall", id),
  setRealm: (id: string, realmId: string) => invoke("hub:setRealm", id, realmId),
  launchInstall: (id: string) => invoke("hub:launchInstall", id),
  openPath: (p: string) => invoke("hub:openPath", p),
  openExternal: (url: string) => invoke("hub:openExternal", url),
  getSettings: () => invoke("hub:getSettings"),
  setSettings: (patch: Record<string, unknown>) => invoke("hub:setSettings", patch),
  getLogs: () => invoke("hub:getLogs"),
  /* RealmDeck v2 */
  listDrives: () => invoke("hub:listDrives"),
  startScan: (req) => invoke("hub:startScan", req),
  cancelScan: (scanId: string) => invoke("hub:cancelScan", scanId),
  onScanProgress: (cb) => {
    const handler = (_e: Electron.IpcRendererEvent, ev: Parameters<typeof cb>[0]) => cb(ev);
    ipcRenderer.on("hub:scanProgress", handler);
    return () => ipcRenderer.off("hub:scanProgress", handler);
  },
  detectReport: (folder: string, requiredClient?: string) =>
    invoke("hub:detectReport", folder, requiredClient),
  registerClient: (folder: string) => invoke("hub:registerClient", folder),
  listClients: () => invoke("hub:listClients"),
  ignoreClient: (id: string, ignored: boolean) => invoke("hub:ignoreClient", id, ignored),
  removeClient: (id: string) => invoke("hub:removeClient", id),
  planSpace: (req) => invoke("hub:planSpace", req),
  maintenanceReport: () => invoke("hub:maintenanceReport"),
  startupHealth: () => invoke("hub:startupHealth"),
  cleanupPreview: () => invoke("hub:cleanupPreview"),
  runCleanup: (paths: string[]) => invoke("hub:runCleanup", paths),
  onDownloadProgress: (cb: (p: DownloadProgress) => void) => {
    const handler = (_e: Electron.IpcRendererEvent, p: DownloadProgress) => cb(p);
    ipcRenderer.on("hub:progress", handler);
    return () => ipcRenderer.off("hub:progress", handler);
  },
  onStats: (cb: (stats: Record<string, ServerStats>) => void) => {
    const handler = (_e: Electron.IpcRendererEvent, s: Record<string, ServerStats>) => cb(s);
    ipcRenderer.on("hub:stats", handler);
    return () => ipcRenderer.off("hub:stats", handler);
  },
};

contextBridge.exposeInMainWorld("wph", bridge);
