import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import type { ServerFeatures } from "@chatswarm/core";
import { api } from "../api";
import { DemoVideo } from "../demo-video";
import { Story } from "../landing/story";
import { Swarm } from "../landing/swarm";
import { LoginButtons } from "../logins";
import "../styles.css";
import "../landing/landing.css";

const REPO = "https://github.com/ayb-0/chat-swarm";

function Landing() {
  const [features, setFeatures] = useState<ServerFeatures | null>(null);
  /** Undefined until known, so the login buttons never flash for someone who is logged in. */
  const [loggedIn, setLoggedIn] = useState<boolean>();
  const failed = new URLSearchParams(location.search).has("error");

  useEffect(() => {
    void api<ServerFeatures>("GET", "/api/features").then(setFeatures);
    // If this fails, people can still log in.
    void api<{ loggedIn: boolean }>("GET", "/api/session").then(
      (session) => setLoggedIn(session.loggedIn),
      () => setLoggedIn(false),
    );
  }, []);

  const start = <Start features={features} loggedIn={loggedIn} />;

  return (
    <>
      <nav className="home-nav">
        <a className="home-brand" href="/">
          <img src="/logo.svg" alt="" width="52" height="52" />
          ChatSwarm
        </a>
        <a href="/mod">Moderators</a>
        <a href={REPO}>GitHub</a>
      </nav>

      <main className="home">
        <header className="home-hero">
          <Swarm />
          <h1>
            Let chat <span>FUCKING</span> SWARM IT
          </h1>
          <p className="home-lead">Viewers tip ideas. Mods filter the slop. Your AI builds the rest live on stream.</p>
          {failed && <p className="error">Login failed. Try again.</p>}
          {start}
          <p className="home-note">Free and open source. Works with Twitch and Kick, YouTube coming soon.</p>
        </header>

        <section className="home-demo">
          <DemoVideo label="Demo: a viewer tips an idea, a mod approves it, the AI builds it into the game, and a bad idea gets undone" />
          <p className="home-note">Demo with simulated tips. The waiting is cut.</p>
        </section>

        <section>
          <h2>
            One tip. <span>One idea in your game.</span>
          </h2>
          <Story />
        </section>

        <section className="home-end">
          <h2>
            It's free. <span>We take no cut.</span>
          </h2>
          <p className="home-lead">Set up in five minutes. No app to install.</p>
          {start}
        </section>
      </main>

      <footer className="home-footer">
        <a href={REPO}>Open source on GitHub</a>
        <a href="/privacy">Privacy</a>
        <a href="/terms">Terms</a>
      </footer>
    </>
  );
}

/** The way in: log in, or go on to the dashboard. Keeps its height while loading, so the page does not jump. */
function Start({ features, loggedIn }: { features: ServerFeatures | null; loggedIn: boolean | undefined }) {
  const noLogins = features && !Object.values(features.logins).some(Boolean) && !features.devMode;
  return (
    <div className="logins home-start">
      {loggedIn && (
        <a className="button login" href="/dashboard">
          Go to your dashboard
        </a>
      )}
      {loggedIn === false && features && (
        <>
          <LoginButtons features={features} />
          {features.devMode && (
            <a className="button login quiet" href="/auth/dev">
              Log in as a test streamer
            </a>
          )}
          {noLogins && <p className="muted">No logins are set up on this server yet.</p>}
        </>
      )}
    </div>
  );
}

createRoot(document.getElementById("root")!).render(<Landing />);
