import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import type { Platform, ServerFeatures } from "@chatswarm/core";
import { api } from "../api";
import "../styles.css";

const LOGINS: { platform: Platform; label: string; color: string }[] = [
  { platform: "twitch", label: "Log in with Twitch", color: "#9146ff" },
  { platform: "youtube", label: "Log in with YouTube", color: "#e62117" },
  { platform: "kick", label: "Log in with Kick", color: "#1f8b0f" },
];

function Landing() {
  const [features, setFeatures] = useState<ServerFeatures | null>(null);
  const failed = new URLSearchParams(location.search).has("error");

  useEffect(() => {
    void api<ServerFeatures>("GET", "/api/features").then(setFeatures);
  }, []);

  const logins = LOGINS.filter(({ platform }) => features?.logins[platform]);

  return (
    <main className="page" style={{ maxWidth: 560, marginTop: "10vh" }}>
      <h1 style={{ fontSize: 40, lineHeight: 1.1, margin: "0 0 12px" }}>ChatSwarm</h1>
      <p style={{ color: "#444", marginBottom: 28 }}>
        Viewers donate with <code>!swarm their idea</code>, your mods approve it, and your own AI builds it live on stream.
      </p>
      {failed && <p className="error">Login failed. Try again.</p>}
      <div style={{ display: "flex", flexDirection: "column", gap: 10, maxWidth: 300 }}>
        {logins.map(({ platform, label, color }) => (
          <a
            key={platform}
            className="button primary"
            href={`/auth/${platform}`}
            style={{ background: color, borderColor: color, textAlign: "center", padding: 11 }}
          >
            {label}
          </a>
        ))}
        {features?.devMode && (
          <a className="button" href="/auth/dev" style={{ textAlign: "center", padding: 11 }}>
            Log in as a test streamer
          </a>
        )}
        {features && logins.length === 0 && !features.devMode && (
          <p className="muted">No logins are set up on this server yet.</p>
        )}
      </div>
      <p className="muted" style={{ marginTop: 40 }}>
        <a href="/privacy">Privacy</a> · <a href="/terms">Terms</a>
      </p>
    </main>
  );
}

createRoot(document.getElementById("root")!).render(<Landing />);
