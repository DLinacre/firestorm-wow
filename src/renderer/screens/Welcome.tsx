import { useState } from "react";
import { BrandMark } from "../components/Emblem";
import { useStore } from "../lib/store";

export function Welcome() {
  const { navigate } = useStore();
  const [step, setStep] = useState(0);

  const finish = (screen: "dashboard" | "wizard") => {
    localStorage.setItem("wph.welcomed", "1");
    navigate(screen);
  };

  return (
    <div className="welcome">
      <div className="welcome-box card" style={{ padding: "44px 40px" }}>
        <BrandMark size={72} />
        <h1>RealmDeck</h1>
        <p className="tagline" style={{ color: "var(--gold, #d8a94b)", marginTop: -6 }}>
          Your World of Warcraft Realm Manager
        </p>
        <p>
          Discover, install, manage and switch between World of Warcraft private servers from one
          beautifully designed application — with live population figures you can actually trust.
        </p>

        {step === 0 && (
          <>
            <ol className="welcome-steps">
              <li>
                <strong>Browse real servers.</strong> Every entry is verified, with live stats from
                each project's official source — never estimates.
              </li>
              <li>
                <strong>Install with guidance.</strong> Pick a server, choose a folder, and let the
                wizard handle downloads, configuration and backups.
              </li>
              <li>
                <strong>Play without conflicts.</strong> Each installation keeps its own realmlist,
                so your characters stay exactly where you left them.
              </li>
            </ol>
            <button className="btn btn-primary btn-lg" onClick={() => setStep(1)}>
              Continue
            </button>
          </>
        )}

        {step === 1 && (
          <>
            <div className="banner info" style={{ textAlign: "left", marginTop: 22 }}>
              <span aria-hidden="true">🛡</span>
              <div>
                <strong>Your data stays yours.</strong> This app stores settings and your game
                library locally, sends no telemetry, asks for no passwords, and only ever talks to
                the official websites listed in the catalogue over HTTPS.
              </div>
            </div>
            <div className="banner warn" style={{ textAlign: "left", marginTop: 12 }}>
              <span aria-hidden="true">⚠</span>
              <div>
                Private servers are unofficial projects. Some launchers are unsigned, so Windows
                SmartScreen or antivirus tools may warn about them — that is expected. Read Help →
                Troubleshooting for details before installing anything.
              </div>
            </div>
            <div className="row mt-3" style={{ justifyContent: "center" }}>
              <button className="btn btn-primary btn-lg" onClick={() => finish("dashboard")}>
                Explore servers
              </button>
              <button className="btn btn-lg" onClick={() => finish("wizard")}>
                Install my first game
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
