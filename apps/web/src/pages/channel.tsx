import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import type { PublicChannel, PublicIdea } from "@chatswarm/core";
import { api } from "../api";
import { ThemeToggle } from "../theme";
import "../styles.css";

const REFRESH_MS = 10_000;
const [, platform, login] = location.pathname.split("/");
const PLATFORM_NAMES: Record<string, string> = { twitch: "Twitch", kick: "Kick", youtube: "YouTube" };
const STATUS_TEXT: Record<PublicIdea["status"], string> = {
  next: "Up next",
  building: "Building now",
  done: "In the game",
  failed: "Did not work",
  undone: "Taken out",
};

/** A streamer's public page: what chat's ideas are doing. Viewers get here from the bot's !swarm reply. */
function ChannelPage() {
  const [channel, setChannel] = useState<PublicChannel | null>(null);
  const [missing, setMissing] = useState(false);

  useEffect(() => {
    const load = () => api<PublicChannel>("GET", `/api/channel/${platform}/${login}`).then(setChannel, () => setMissing(true));
    void load();
    const timer = setInterval(load, REFRESH_MS);
    return () => clearInterval(timer);
  }, []);

  if (missing) {
    return (
      <main className="page">
        <h1>No ChatSwarm here</h1>
        <p className="hint">
          {login} does not use ChatSwarm on {PLATFORM_NAMES[platform!] ?? platform}. <a href="/">What is ChatSwarm?</a>
        </p>
      </main>
    );
  }
  if (!channel) return null;

  const building = channel.ideas.filter((idea) => idea.status === "building");
  const next = channel.ideas.filter((idea) => idea.status === "next").reverse();
  const finished = channel.ideas.filter((idea) => idea.status !== "building" && idea.status !== "next");

  return (
    <main className="page">
      <header className="page-header">
        <h1>{channel.displayName}'s swarm</h1>
        <ThemeToggle />
      </header>
      <section className="card">
        {channel.game && (
          <p style={{ margin: "0 0 12px" }}>
            This stream is building: <b>{channel.game}</b>
          </p>
        )}
        <h2>How it works</h2>
        <p className="hint" style={{ margin: 0 }}>
          Tip, cheer or send Kicks with <code>!swarm your idea</code> in the message. If the mods approve it, the streamer's AI
          builds it live on stream. It's a donation, not a purchase: mods pick which ideas get built, and skipped ideas are not
          refunded. <a href="/terms">Terms</a>
          {channel.paused && <b> The swarm is paused right now.</b>}
        </p>
      </section>
      <IdeaList title="Building now" ideas={building} empty="Nothing right now." />
      <IdeaList title="Up next" ideas={next} empty="The queue is empty. Your idea could be next." />
      <IdeaList title="Recent" ideas={finished} empty="Nothing built yet." />
      <p className="muted">
        <a href="/">ChatSwarm</a> · <a href="/privacy">Privacy</a>
      </p>
    </main>
  );
}

function IdeaList({ title, ideas, empty }: { title: string; ideas: PublicIdea[]; empty: string }) {
  return (
    <section className="card">
      <h2>{title}</h2>
      {ideas.length === 0 && <p className="muted">{empty}</p>}
      {ideas.map((idea) => (
        <div key={idea.number} className="row">
          <span className="grow">
            <b>#{idea.number}</b> {idea.text} <span className="muted">· {idea.viewer}</span>
          </span>
          <span
            className={`state ${idea.status === "done" || idea.status === "building" ? "ok" : idea.status === "failed" ? "error" : "off"}`}
          >
            {STATUS_TEXT[idea.status]}
          </span>
        </div>
      ))}
    </section>
  );
}

createRoot(document.getElementById("root")!).render(<ChannelPage />);
