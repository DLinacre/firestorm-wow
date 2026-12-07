/** Application state: catalogue, live statistics, library and navigation. */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { Catalogue, InstallEntry, Server, ServerStats, SettingsValues } from "@shared/types";
import { bridge } from "./bridge";

export type Screen =
  | "welcome"
  | "dashboard"
  | "server"
  | "compare"
  | "library"
  | "wizard"
  | "settings"
  | "troubleshooting"
  | "discover"
  | "clients"
  | "storage"
  | "downloads"
  | "maintenance";

export interface NavParams {
  serverId?: string;
  installId?: string;
}

interface Toast {
  id: number;
  kind: "info" | "error" | "success";
  text: string;
}

interface StoreValue {
  ready: boolean;
  loadError: string | null;
  catalogue: Catalogue | null;
  stats: Record<string, ServerStats>;
  statsLoading: boolean;
  statsError: string | null;
  installs: InstallEntry[];
  settings: SettingsValues | null;
  screen: Screen;
  params: NavParams;
  compare: string[];
  toasts: Toast[];
  navigate: (screen: Screen, params?: NavParams) => void;
  refreshStats: (force?: boolean) => Promise<void>;
  reloadInstalls: () => Promise<void>;
  reloadSettings: () => Promise<void>;
  toggleCompare: (serverId: string) => void;
  clearCompare: () => void;
  toggleFavourite: (serverId: string) => Promise<void>;
  toast: (text: string, kind?: Toast["kind"]) => void;
  serverById: (id: string) => Server | null;
}

const StoreContext = createContext<StoreValue | null>(null);

const COMPARE_KEY = "wph.compare";

export function StoreProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [catalogue, setCatalogue] = useState<Catalogue | null>(null);
  const [stats, setStats] = useState<Record<string, ServerStats>>({});
  const [statsLoading, setStatsLoading] = useState(false);
  const [statsError, setStatsError] = useState<string | null>(null);
  const [installs, setInstalls] = useState<InstallEntry[]>([]);
  const [settings, setSettings] = useState<SettingsValues | null>(null);
  const [screen, setScreen] = useState<Screen>(() => {
    const params = new URLSearchParams(window.location.search);
    const skipWelcome =
      params.get("screenshots") === "1" || localStorage.getItem("wph.welcomed") === "1";
    return skipWelcome ? "dashboard" : "welcome";
  });
  const [params, setParams] = useState<NavParams>({});
  const [compare, setCompare] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(COMPARE_KEY);
      const parsed = raw ? (JSON.parse(raw) as unknown) : [];
      return Array.isArray(parsed)
        ? parsed.filter((x): x is string => typeof x === "string").slice(0, 4)
        : [];
    } catch {
      return [];
    }
  });
  const [toasts, setToasts] = useState<Toast[]>([]);
  const toastId = useRef(0);
  const mounted = useRef(true);

  const toast = useCallback((text: string, kind: Toast["kind"] = "info") => {
    const id = ++toastId.current;
    setToasts((t) => [...t, { id, kind, text }]);
    setTimeout(
      () => {
        if (mounted.current) setToasts((t) => t.filter((x) => x.id !== id));
      },
      kind === "error" ? 8000 : 4500,
    );
  }, []);

  const navigate = useCallback((next: Screen, nextParams: NavParams = {}) => {
    setScreen(next);
    setParams(nextParams);
    window.scrollTo({ top: 0 });
  }, []);

  const reloadInstalls = useCallback(async () => {
    const res = await bridge.listInstalls();
    if (res.ok && res.value) setInstalls(res.value);
  }, []);

  const reloadSettings = useCallback(async () => {
    const res = await bridge.getSettings();
    if (res.ok && res.value) setSettings(res.value);
  }, []);

  const refreshStats = useCallback(async (force = false) => {
    setStatsLoading(true);
    try {
      const res = await bridge.refreshStats(undefined);
      if (res.ok && res.value) {
        setStats((prev) => ({ ...prev, ...res.value }));
        setStatsError(null);
      } else {
        setStatsError(res.error ?? "Live statistics temporarily unavailable");
      }
    } catch (e) {
      setStatsError(e instanceof Error ? e.message : "Live statistics temporarily unavailable");
    } finally {
      if (mounted.current) setStatsLoading(false);
      void force;
    }
  }, []);

  // Initial load.
  useEffect(() => {
    mounted.current = true;
    void (async () => {
      const catRes = await bridge.getCatalogue();
      if (!mounted.current) return;
      if (catRes.ok && catRes.value) {
        setCatalogue(catRes.value);
        setReady(true);
        await refreshStats(false);
        await reloadInstalls();
        await reloadSettings();
        // Lightweight startup check: warn about registered folders that are
        // gone (moved game, disconnected drive) without interrupting use.
        try {
          const res = await bridge.startupHealth();
          if (res.ok && res.value && res.value.length > 0 && res.value.length <= 5) {
            for (const warning of res.value) toast(warning, "info");
          }
        } catch {
          /* never block startup on health checks */
        }
      } else {
        setLoadError(catRes.error ?? "The server catalogue could not be loaded.");
        setReady(true);
      }
    })();
    const offProgressFree = bridge.onStats((incoming) => {
      setStats((prev) => ({ ...prev, ...incoming }));
    });
    return () => {
      mounted.current = false;
      offProgressFree();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Background polling for the browser dev mode (the desktop app receives
  // pushed updates from its main process ticker instead).
  useEffect(() => {
    const id = window.setInterval(() => {
      void refreshStats(false);
    }, 120_000);
    return () => window.clearInterval(id);
  }, [refreshStats]);

  const toggleCompare = useCallback((serverId: string) => {
    setCompare((prev) => {
      const next = prev.includes(serverId)
        ? prev.filter((x) => x !== serverId)
        : prev.length >= 4
          ? prev
          : [...prev, serverId];
      try {
        localStorage.setItem(COMPARE_KEY, JSON.stringify(next));
      } catch {
        /* ignore */
      }
      return next;
    });
  }, []);

  const clearCompare = useCallback(() => {
    setCompare([]);
    try {
      localStorage.removeItem(COMPARE_KEY);
    } catch {
      /* ignore */
    }
  }, []);

  const serverById = useCallback(
    (id: string) => catalogue?.servers.find((s) => s.id === id) ?? null,
    [catalogue],
  );

  const toggleFavourite = useCallback(
    async (serverId: string) => {
      setSettings((prev) => {
        if (!prev) return prev;
        const current = prev.favouriteServerIds ?? [];
        const next = current.includes(serverId)
          ? current.filter((x) => x !== serverId)
          : [...current, serverId];
        // Persist in the background; local state updates instantly.
        void bridge.setSettings({ favouriteServerIds: next }).then((res) => {
          if (!res.ok) toast(res.error ?? "Could not save favourites.", "error");
        });
        return { ...prev, favouriteServerIds: next };
      });
    },
    [toast],
  );

  const value = useMemo<StoreValue>(
    () => ({
      ready,
      loadError,
      catalogue,
      stats,
      statsLoading,
      statsError,
      installs,
      settings,
      screen,
      params,
      compare,
      toasts,
      navigate,
      refreshStats,
      reloadInstalls,
      reloadSettings,
      toggleCompare,
      clearCompare,
      toggleFavourite,
      toast,
      serverById,
    }),
    [
      ready,
      loadError,
      catalogue,
      stats,
      statsLoading,
      statsError,
      installs,
      settings,
      screen,
      params,
      compare,
      toasts,
      navigate,
      refreshStats,
      reloadInstalls,
      reloadSettings,
      toggleCompare,
      clearCompare,
      toggleFavourite,
      toast,
      serverById,
    ],
  );

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
}

export function useStore(): StoreValue {
  const ctx = useContext(StoreContext);
  if (!ctx) throw new Error("useStore must be used inside StoreProvider");
  return ctx;
}
