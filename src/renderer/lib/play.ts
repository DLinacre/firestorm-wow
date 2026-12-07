/** PLAY behaviour: launch the game, or honestly redirect launcher-based projects. */
import { bridge } from "./bridge";
import type { InstallEntry, Server } from "@shared/types";

export type ToastFn = (text: string, kind?: "info" | "error" | "success") => void;

export async function playInstall(
  entry: InstallEntry,
  server: Server | null,
  toast: ToastFn,
): Promise<boolean> {
  if (server?.connection.type === "launcher") {
    // This project's realmlist is managed by its official launcher — the Hub
    // does not fake a direct game start that would fail to connect.
    const res = await bridge.openExternal(server.website);
    toast(
      res.ok
        ? `${server.name} connects through its official launcher. The official page was opened — install/run the launcher, then press Play again.`
        : (res.error ?? "Could not open the official launcher page."),
      res.ok ? "info" : "error",
    );
    return false;
  }
  const res = await bridge.launchInstall(entry.id);
  if (!res.ok) {
    toast(res.error ?? "Could not start the game.", "error");
    return false;
  }
  return true;
}
