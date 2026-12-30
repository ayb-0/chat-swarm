import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import type { Platform, ServerFeatures } from "@chatswarm/core";
import { api } from "../api";
import { DemoVideo } from "../demo-video";
import "../styles.css";

const REPO = "https://github.com/ayb-0/chat-swarm";

const LOGINS: { platform: Platform; label: string; color: string }[] = [
  { platform: "twitch", label: "Log in with Twitch", color: "#9146ff" },
  { platform: "kick", label: "Log in with Kick", color: "#1f8b0f" },
  { platform: "youtube", label: "Log in with YouTube", color: "#e62117" },
];

const STEPS = [
  {
    title: "Chat sends it",
    text: (
      <>
        Tip, cheer or throw Kicks with <code>!swarm make every enemy scream when it dies</code>
      </>
    ),
  },
  {
    title: "Mods filter the slop",
    text: (
      <>
        <code>!approve 3</code> for the W ideas, <code>!skip 3</code> for the cringe. Nothing reaches your AI without a yes.
      </>
    ),
  },
  {
    title: "The swarm builds it",
    text: (
      <>
        Your AI ships it live while chat watches. Regret it? <code>!undo 3</code>
      </>
    ),
  },
];

const FEATURES = [
  [
    "Bring your own AI",
    "Claude Code or Codex, in the app or the CLI. Keep vibecoding the way you already do; ChatSwarm feeds it chat.",
  ],
  [
    "Every idea is a tip",
    "Ideas come with tips, bits and Kicks through Twitch, Kick, StreamElements and Streamlabs. We take no cut.",
  ],
  ["Live in five minutes", "Log in, drop the overlay in OBS, paste one line into your AI. No app to install."],
  [
    "Chaos, contained",
    "Mods approve everything, viewer text is treated as untrusted, and Panic skips everything that is waiting.",
  ],
];

/** Invented viewers and ideas for the alert preview, the kind of thing chat sends on a vibecoding stream. */
const EXAMPLES = [
  { viewer: "ThomasX72", amount: "€15", idea: "make the floor lava" },
  { viewer: "juicer_99", amount: "500 bits", idea: "add a boss that is just a giant juice box" },
  { viewer: "kekw_enjoyer", amount: "1000 Kicks", idea: "every time you jump, the music speeds up" },
  { viewer: "modcheck", amount: "$10", idea: "give the player a rubber chicken that does 9999 damage" },
  { viewer: "rotbrain", amount: "€20", idea: "rename every enemy to the last person who tipped" },
];

/** A made-up slice of chat with the bot's real replies (see announce() in chat/bot.ts), so streamers see the loop in one glance. */
const CHAT: { user: string; text: string; bot?: boolean }[] = [
  { user: "juicer_99", text: "!swarm add a boss that is just a giant juice box" },
  {
    user: "ChatSwarmBot",
    text: "New idea #7 from @juicer_99. Mods: read it in the queue, then !approve 7 or !skip 7",
    bot: true,
  },
  { user: "a_mod", text: "!approve 7" },
  {
    user: "ChatSwarmBot",
    text: '#7 approved: "add a boss that is just a giant juice box". The swarm builds it next.',
    bot: true,
  },
  { user: "viewer123", text: "NO WAY 😭" },
  { user: "ChatSwarmBot", text: "#7 is in the game. GG @juicer_99!", bot: true },
];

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

  const showLogins = features && loggedIn === false;
  const logins = LOGINS.filter(({ platform }) => showLogins && features.logins[platform]);

  return (
    <main className="page home">
      <nav className="home-nav">
        <strong>
          <img src="/logo.svg" alt="" width="36" height="36" />
          ChatSwarm
        </strong>
        {loggedIn && <a href="/dashboard">Dashboard</a>}
        <a href="/mod">Moderators</a>
        <a href={REPO}>GitHub</a>
      </nav>

      <section className="home-hero">
        <div>
          <h1>Let chat FUCKING SWARM IT</h1>
          <p className="home-lead">
            Your viewers throw ideas at your AI with <code>!swarm</code> and a tip. Mods filter the slop, your AI builds the rest
            live on stream, and every idea pays.
          </p>
          {failed && <p className="error">Login failed. Try again.</p>}
          <div className="home-logins">
            {loggedIn && (
              <a className="button primary brand accent" href="/dashboard">
                Go to your dashboard
              </a>
            )}
            {logins.map(({ platform, label, color }) => (
              <a
                key={platform}
                className="button primary brand"
                href={`/auth/${platform}`}
                style={{ background: color, borderColor: color }}
              >
                {label}
              </a>
            ))}
            {showLogins && features.devMode && (
              <a className="button" href="/auth/dev">
                Log in as a test streamer
              </a>
            )}
            {showLogins && logins.length === 0 && !features.devMode && (
              <p className="muted">No logins are set up on this server yet.</p>
            )}
          </div>
          <p className="muted">Free and open source. Works with Twitch and Kick, YouTube coming soon.</p>
        </div>
        <AlertPreview />
      </section>

      <section className="home-demo">
        <DemoVideo label="Demo: viewers tip ideas that become part of a game, and mods undo a bad one" />
        <p className="muted">Demo with simulated tips. The waiting is cut.</p>
      </section>

      <section className="home-loop">
        <div>
          <h2>Built for vibecoding streams</h2>
          <p className="home-lead">
            You're already ZERGING live with an AI. ChatSwarm hands chat the keyboard, with a tip as the entry fee and your mods
            as the bouncers.
          </p>
        </div>
        <ChatPreview />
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
        <h2>What you get</h2>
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

/** The real on-stream alert, cycling through example ideas. */
function AlertPreview() {
  const [index, setIndex] = useState(0);
  useEffect(() => {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const timer = setInterval(() => setIndex((i) => (i + 1) % EXAMPLES.length), 3200);
    return () => clearInterval(timer);
  }, []);
  const { viewer, amount, idea } = EXAMPLES[index]!;

  return (
    <div className="alert-preview" aria-label="Example of the alert on stream">
      <div className="alert-preview-inner" key={index}>
        <div className="alert-preview-title">
          {viewer} joined the swarm <span>{amount}</span>
        </div>
        <div className="alert-preview-idea">{idea}</div>
        <div className="alert-preview-label">
          <img src="/logo.svg" alt="" width={24} height={24} />
          ChatSwarm
        </div>
      </div>
    </div>
  );
}

function ChatPreview() {
  return (
    <div className="chat-preview" aria-label="Example of chat with ChatSwarm">
      {CHAT.map(({ user, text, bot }, index) => (
        <div key={index} className={bot ? "chat-line bot" : "chat-line"}>
          <strong>{user}:</strong> {text}
        </div>
      ))}
    </div>
  );
}

createRoot(document.getElementById("root")!).render(<Landing />);
