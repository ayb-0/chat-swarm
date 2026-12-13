import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import type { Platform, ServerFeatures } from "@chatswarm/core";
import { api } from "../api";
import { ThemeToggle } from "../theme";
import "../styles.css";

const REPO = "https://github.com/ayb-0/chat-swarm";

const LOGINS: { platform: Platform; label: string; color: string }[] = [
  { platform: "twitch", label: "Log in with Twitch", color: "#9146ff" },
  { platform: "kick", label: "Log in with Kick", color: "#1f8b0f" },
  { platform: "youtube", label: "Log in with YouTube", color: "#e62117" },
];

const STEPS = [
  {
    title: "A viewer sends an idea",
    text: (
      <>
        With a tip, bits or Kicks: <code>!swarm make the floor lava</code>
      </>
    ),
  },
  {
    title: "Your mods approve it",
    text: (
      <>
        In chat with <code>!approve 3</code>, or with one click in the queue. Nothing reaches your AI without a yes.
      </>
    ),
  },
  {
    title: "Your AI builds it live",
    text: "Claude Code, Codex or the Claude app picks it up and builds it while your viewers watch the alert.",
  },
];

const FEATURES = [
  ["Your own AI", "Keep using Claude Code, Codex or the Claude app. ChatSwarm just feeds it approved ideas."],
  [
    "Your money stays yours",
    "Tips, bits and Kicks go through Twitch, Kick, StreamElements and Streamlabs as always. We take no cut.",
  ],
  ["Five-minute setup", "Log in, add the overlay to OBS, paste one line into your AI. No app to install."],
  ["Safe by default", "Mods approve every idea, viewer text is treated as untrusted, and Pause or Panic stops it all."],
];

function Landing() {
  const [features, setFeatures] = useState<ServerFeatures | null>(null);
  const failed = new URLSearchParams(location.search).has("error");

  useEffect(() => {
    void api<ServerFeatures>("GET", "/api/features").then(setFeatures);
  }, []);

  const logins = LOGINS.filter(({ platform }) => features?.logins[platform]);

  return (
    <main className="page home">
      <nav className="home-nav">
        <strong>ChatSwarm</strong>
        <a href={REPO}>GitHub</a>
        <ThemeToggle />
      </nav>

      <section className="home-hero">
        <div>
          <h1>Let your chat build with your AI.</h1>
          <p className="home-lead">
            Viewers tip with <code>!swarm</code> and an idea, your mods approve it, and your own AI builds it live on stream. You
            earn from every idea.
          </p>
          {failed && <p className="error">Login failed. Try again.</p>}
          <div className="home-logins">
            {logins.map(({ platform, label, color }) => (
              <a
                key={platform}
                className="button primary"
                href={`/auth/${platform}`}
                style={{ background: color, borderColor: color }}
              >
                {label}
              </a>
            ))}
            {features?.devMode && (
              <a className="button" href="/auth/dev">
                Log in as a test streamer
              </a>
            )}
            {features && logins.length === 0 && !features.devMode && (
              <p className="muted">No logins are set up on this server yet.</p>
            )}
          </div>
          <p className="muted">Free and open source. Works with Twitch and Kick, YouTube coming soon.</p>
        </div>
        <AlertPreview />
      </section>

      <section>
        <h2>How it works</h2>
        <ol className="home-steps">
          {STEPS.map(({ title, text }) => (
            <li key={title} className="card">
              <h3>{title}</h3>
              <p>{text}</p>
            </li>
          ))}
        </ol>
      </section>

      <section>
        <h2>Made for streamers</h2>
        <div className="home-features">
          {FEATURES.map(([title, text]) => (
            <div key={title}>
              <h3>{title}</h3>
              <p>{text}</p>
            </div>
          ))}
        </div>
      </section>

      <footer className="home-footer muted">
        <a href={REPO}>Open source on GitHub</a> · <a href="/privacy">Privacy</a> · <a href="/terms">Terms</a>
      </footer>
    </main>
  );
}

/** A still of the real on-stream alert, so streamers see what their viewers will see. */
function AlertPreview() {
  return (
    <div className="alert-preview" aria-label="Example of the alert on stream">
      <div className="alert-preview-inner">
        <div className="alert-preview-title">
          ThomasX72 joined the swarm <span>€15</span>
        </div>
        <div className="alert-preview-idea">make the floor lava</div>
        <div className="alert-preview-label">ChatSwarm</div>
      </div>
    </div>
  );
}

createRoot(document.getElementById("root")!).render(<Landing />);
