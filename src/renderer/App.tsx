import { useEffect, type ComponentType, type SVGProps } from "react";
import {
  LayoutDashboard,
  Gamepad2,
  Layers,
  Search,
  HardDrive,
  Download,
  Wrench,
  Scale,
  Settings as SettingsIcon,
  HelpCircle,
} from "lucide-react";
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
import { Discover } from "./screens/Discover";
import { Clients } from "./screens/Clients";
import { Storage } from "./screens/Storage";
import { Downloads } from "./screens/Downloads";
import { Maintenance } from "./screens/Maintenance";

type IconType = ComponentType<SVGProps<SVGSVGElement> & { size?: number | string }>;

interface NavItem {
  screen: Screen;
  label: string;
  icon: IconType;
}

interface NavGroup {
  title: string;
  items: NavItem[];
}

/** Grouped navigation — related areas together, never overcrowded. */
const NAV_GROUPS: NavGroup[] = [
  {
    title: "Play",
    items: [{ screen: "dashboard", label: "Dashboard", icon: LayoutDashboard }],
  },
  {
    title: "Games",
    items: [
      { screen: "library", label: "Installed games", icon: Gamepad2 },
      { screen: "clients", label: "Shared library", icon: Layers },
      { screen: "discover", label: "Scan my PC", icon: Search },
    ],
  },
  {
    title: "System",
    items: [
      { screen: "storage", label: "Storage", icon: HardDrive },
      { screen: "downloads", label: "Downloads", icon: Download },
      { screen: "maintenance", label: "Maintenance", icon: Wrench },
    ],
  },
  {
    title: "Discover",
    items: [{ screen: "compare", label: "Compare servers", icon: Scale }],
  },
  {
    title: "Help",
    items: [
      { screen: "settings", label: "Settings", icon: SettingsIcon },
      { screen: "troubleshooting", label: "Help", icon: HelpCircle },
    ],
  },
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
          <div className="brand-title">RealmDeck</div>
          <div className="brand-sub">Your WoW Realm Manager</div>
        </div>
      </div>
      <nav aria-label="Main">
        {NAV_GROUPS.map((group) => (
          <div key={group.title} className="nav-group">
            <div className="nav-group-title">{group.title}</div>
            {group.items.map((item) => {
              const badge = badges[item.screen];
              const Icon = item.icon;
              const active =
                screen === item.screen ||
                (item.screen === "dashboard" && screen === "server") ||
                (item.screen === "library" && screen === "wizard");
              return (
                <button
                  key={`${item.screen}-${item.label}`}
                  className={`nav-btn ${active ? "active" : ""}`}
                  onClick={() => navigate(item.screen)}
                  aria-current={active ? "page" : undefined}
                >
                  <span className="icon" aria-hidden="true">
                    <Icon size={16} />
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
          </div>
        ))}
      </nav>
      <div className="sidebar-footer">
        <span>RealmDeck</span>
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
        <h1 style={{ fontSize: 24 }}>Summoning the realm list…</h1>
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
        "discover",
        "clients",
        "storage",
        "downloads",
        "maintenance",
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
        {screen === "discover" && <Discover />}
        {screen === "clients" && <Clients />}
        {screen === "storage" && <Storage />}
        {screen === "downloads" && <Downloads />}
        {screen === "maintenance" && <Maintenance />}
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
