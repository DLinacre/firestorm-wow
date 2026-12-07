import { useEffect } from "react";
import { StoreProvider, useStore, type Screen } from "./lib/store";
import { BrandMark } from "./components/Emblem";
import { Dashboard } from "./screens/Dashboard";
import { ServerDetails } from "./screens/ServerDetails";
import { Compare } from "./screens/Compare";
import { Library } from "./screens/Library";
import { Wizard } from "./screens/Wizard";
import { Settings } from "./screens/Settings";
import { Troubleshooting } from "./screens/Troubleshooting";
import { Welcome } from "./screens/Welcome";

const NAV: { screen: Screen; label: string; icon: string }[] = [
  { screen: "dashboard", label: "Servers", icon: "❖" },
  { screen: "library", label: "Installed games", icon: "▣" },
  { screen: "compare", label: "Compare", icon: "⇄" },
  { screen: "settings", label: "Settings", icon: "⚙" },
  { screen: "troubleshooting", label: "Help", icon: "⚑" },
];

function Sidebar() {
  const { screen, navigate, installs, compare } = useStore();
  const badges: Partial<Record<Screen, number>> = {
    library: installs.length,
    compare: compare.length,
  };
  return (
    <aside className="sidebar">
      <div className="brand">
        <BrandMark />
        <div className="brand-text">
          <div className="brand-title">
            WoW Private
            <br />
            Server Hub
          </div>
          <div className="brand-sub">by Emberforge</div>
        </div>
      </div>
      {NAV.map((item) => {
        const badge = badges[item.screen];
        return (
          <button
            key={item.screen}
            className={`nav-btn ${screen === item.screen ? "active" : ""}`}
            onClick={() => navigate(item.screen)}
            aria-current={screen === item.screen ? "page" : undefined}
          >
            <span className="icon" aria-hidden="true">
              {item.icon}
            </span>
            <span className="nav-label">{item.label}</span>
            {badge !== undefined && badge > 0 && (
              <span className="chip gold" style={{ marginLeft: "auto" }}>
                {badge}
              </span>
            )}
          </button>
        );
      })}
      <div className="sidebar-footer">
        <span>Emberforge edition</span>
        <span>Unofficial community tool · not affiliated with Blizzard</span>
      </div>
    </aside>
  );
}

function Toasts() {
  const { toasts } = useStore();
  return (
    <div className="toasts" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`toast ${t.kind}`}>
          {t.text}
        </div>
      ))}
    </div>
  );
}

function LoadingScreen() {
  return (
    <div className="welcome">
      <div className="welcome-box">
        <BrandMark size={64} />
        <h1 style={{ fontSize: 24 }}>Lighting the beacons…</h1>
        <div className="skeleton" style={{ height: 14, marginTop: 20 }} />
        <div
          className="skeleton"
          style={{
            height: 14,
            marginTop: 10,
            width: "70%",
            marginLeft: "auto",
            marginRight: "auto",
          }}
        />
      </div>
    </div>
  );
}

function FatalError({ message }: { message: string }) {
  return (
    <div className="welcome">
      <div className="welcome-box">
        <BrandMark size={64} />
        <h1 style={{ fontSize: 24 }}>The catalogue could not be loaded</h1>
        <p>{message}</p>
        <p className="faint small">
          Try reinstalling the application, or check the installation for missing files (Help →
          Repair).
        </p>
      </div>
    </div>
  );
}

function AppInner() {
  const { ready, loadError, screen } = useStore();

  // Support the CI screenshot flow: window.__wph_screenshot(view) resolves
  // once the requested view has finished its first render + stats settle.
  useEffect(() => {
    let pending: { resolve: (v: boolean) => void; timer: number } | null = null;
    window.__wph_screenshot = (view: string) => {
      const target = view as Screen;
      const valid: Screen[] = [
        "dashboard",
        "server",
        "library",
        "compare",
        "wizard",
        "settings",
        "troubleshooting",
      ];
      if (!valid.includes(target)) return Promise.resolve(false);
      return new Promise<boolean>((resolve) => {
        if (pending) {
          window.clearTimeout(pending.timer);
          pending.resolve(false);
        }
        const store = (window as unknown as { __wph_nav?: (s: Screen) => void }).__wph_nav;
        if (store) store(target === "server" ? "server" : target);
        const timer = window.setTimeout(() => {
          pending = null;
          resolve(true);
        }, 2600);
        pending = { resolve, timer };
      });
    };
    return () => {
      if (pending) window.clearTimeout(pending.timer);
      delete window.__wph_screenshot;
    };
  }, []);

  if (!ready) return <LoadingScreen />;
  if (loadError) return <FatalError message={loadError} />;

  const fullscreen = screen === "welcome" || screen === "wizard";

  return (
    <div className={`app-shell ${fullscreen ? "fullscreen" : ""}`}>
      {!fullscreen && <Sidebar />}
      <div className="main-col">
        {screen === "welcome" && <Welcome />}
        {screen === "dashboard" && <Dashboard />}
        {screen === "server" && <ServerDetails />}
        {screen === "compare" && <Compare />}
        {screen === "library" && <Library />}
        {screen === "wizard" && <Wizard />}
        {screen === "settings" && <Settings />}
        {screen === "troubleshooting" && <Troubleshooting />}
      </div>
      <Toasts />
    </div>
  );
}

export function App() {
  return (
    <StoreProvider>
      <NavBridge />
      <AppInner />
    </StoreProvider>
  );
}

/** Exposes navigation to the screenshot driver (see AppInner). */
function NavBridge() {
  const { navigate } = useStore();
  useEffect(() => {
    (window as unknown as { __wph_nav: (s: Screen) => void }).__wph_nav = (s) => navigate(s);
    return () => {
      delete (window as unknown as { __wph_nav?: (s: Screen) => void }).__wph_nav;
    };
  }, [navigate]);
  return null;
}
