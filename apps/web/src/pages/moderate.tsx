import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import type { ModChannel, Platform, Prompt, PromptStatus, ServerFeatures } from "@chatswarm/core";
import { api } from "../api";
import { useLiveQueue } from "../queue/use-live-queue";
import { ThemeToggle } from "../theme";
import { ToastProvider, useAction } from "../toast";
import "../styles.css";

/** The streamer's own OBS dock opens this page with a key; moderators come to /mod and log in. */
const key = new URLSearchParams(location.search).get("key");
const SETTLED: PromptStatus[] = ["done", "failed", "skipped", "undone"];

/** Buttons each status gets. */
const ACTIONS: Partial<
  Record<PromptStatus, { action: "approve" | "skip" | "undo" | "block" | "fail"; label: string; className?: string }[]>
> = {
  pending: [
    { action: "approve", label: "Approve", className: "good" },
    { action: "skip", label: "Skip" },
    { action: "block", label: "Skip & block viewer", className: "danger" },
  ],
  approved: [{ action: "skip", label: "Skip" }],
  delivered: [{ action: "fail", label: "Mark as failed" }],
  building: [{ action: "fail", label: "Mark as failed" }],
  done: [{ action: "undo", label: "Undo" }],
  undoing: [{ action: "fail", label: "Undo failed" }],
};

/**
 * The queue for one channel. Also used as an OBS dock, so it stays compact.
 * `access` is the query that opens it: a key, or a channel for a logged-in moderator.
 * Only key holders type a name; logged-in moderators act under their own.
 */
function Queue({ access, title, askName }: { access: string; title: string; askName: boolean }) {
  const { prompts, paused, connected } = useLiveQueue(access);
  const [name, setName] = useState(() => readName());
  const run = useAction();

  const post = (path: string) => run(() => api("POST", `${path}?${access}`, { moderator: name.trim() || "moderator" }));
  const panic = () =>
    confirm("Pause the swarm and skip everything waiting? An AI that is building right now keeps going until you stop it.") &&
    post("/api/queue/panic");

  return (
    <main className="page" style={{ padding: 12 }}>
      <header className="page-header" style={{ flexWrap: "wrap", gap: 8, marginBottom: 8 }}>
        <h1 style={{ fontSize: 16 }}>{title}</h1>
        {askName && (
          <input
            type="text"
            placeholder="Your name"
            aria-label="Your name for the moderator log"
            maxLength={50}
            style={{ width: 110 }}
            value={name}
            onChange={(e) => (setName(e.target.value), saveName(e.target.value))}
          />
        )}
        <button onClick={() => post(paused ? "/api/queue/resume" : "/api/queue/pause")}>{paused ? "Resume" : "Pause"}</button>
        <button className="danger" onClick={panic}>
          Panic
        </button>
        <ThemeToggle />
      </header>
      <p className={paused ? "warn" : "muted"} style={{ margin: "0 0 12px" }}>
        {!connected ? "Disconnected, retrying…" : paused ? "Paused: nothing goes to the AI" : "Live"}
      </p>
      {prompts.length === 0 && connected && <p className="muted">No prompts yet.</p>}
      {prompts.map((prompt) => (
        <PromptCard
          key={prompt.id}
          prompt={prompt}
          onAction={(action) =>
            (action !== "block" || confirm(`Ignore every idea from ${prompt.donation.viewer} from now on?`)) &&
            post(`/api/queue/${prompt.id}/${action}`)
          }
        />
      ))}
    </main>
  );
}

function PromptCard({ prompt, onAction }: { prompt: Prompt; onAction: (action: string) => void }) {
  const { viewer, money } = prompt.donation;
  const amount = money.currency === "TEST" ? "test" : `${money.amount} ${money.currency}`;
  return (
    <div className="card" style={{ padding: "10px 12px", marginBottom: 8, opacity: SETTLED.includes(prompt.status) ? 0.55 : 1 }}>
      <div className="muted">
        #{prompt.number} · {viewer} · {amount} · {prompt.status.replace("_", " ")}
      </div>
      <div style={{ margin: "4px 0 6px", fontSize: 15, wordBreak: "break-word" }}>{prompt.text}</div>
      {prompt.safety.level !== "ok" && (
        <div className={prompt.safety.level === "block" ? "error" : "warn"} style={{ marginBottom: 6 }}>
          {prompt.safety.level === "block" ? "Blocked" : "Warning"}: {prompt.safety.reason}
        </div>
      )}
      {(ACTIONS[prompt.status] ?? []).map(({ action, label, className }) => (
        <button key={action} className={className} style={{ marginRight: 6 }} onClick={() => onAction(action)}>
          {label}
        </button>
      ))}
    </div>
  );
}

/** The moderator's name is remembered in this browser. Storage can be blocked, e.g. in some OBS setups. */
function readName(): string {
  try {
    return localStorage.getItem("chatswarm-moderator") ?? "";
  } catch {
    return "";
  }
}

function saveName(name: string): void {
  try {
    localStorage.setItem("chatswarm-moderator", name.trim());
  } catch {
    // Not remembered; it still works for this session.
  }
}

const LOGINS: { platform: Platform; label: string; color: string }[] = [
  { platform: "twitch", label: "Log in with Twitch", color: "#9146ff" },
  { platform: "kick", label: "Log in with Kick", color: "#1f8b0f" },
  { platform: "youtube", label: "Log in with YouTube", color: "#e62117" },
];

type ModState = { kind: "loading" } | { kind: "login"; features: ServerFeatures } | { kind: "in"; channels: ModChannel[] };

/** /mod: log in with the platform you moderate on, then pick a channel. */
function ModHome() {
  const [state, setState] = useState<ModState>({ kind: "loading" });
  const [channelId, setChannelId] = useState(() => new URLSearchParams(location.search).get("channel"));

  useEffect(() => {
    void (async () => {
      // Not through api(): a 401 here means "show the login", not "back to the homepage".
      const response = await fetch("/api/mod/channels");
      if (response.ok) {
        const { channels } = (await response.json()) as { channels: ModChannel[] };
        setState({ kind: "in", channels });
      } else {
        setState({ kind: "login", features: await api<ServerFeatures>("GET", "/api/features") });
      }
    })();
  }, []);

  if (state.kind === "loading") return null;
  if (state.kind === "login") return <ModLogin features={state.features} />;

  const channel = state.channels.find((c) => c.streamerId === channelId) ?? state.channels[0];
  if (!channel) return <NoChannels />;

  return (
    <>
      {state.channels.length > 1 && (
        <div className="page" style={{ padding: "12px 12px 0" }}>
          <select value={channel.streamerId} onChange={(e) => setChannelId(e.target.value)} aria-label="Channel">
            {state.channels.map((c) => (
              <option key={c.streamerId} value={c.streamerId}>
                {c.displayName}
              </option>
            ))}
          </select>
        </div>
      )}
      <Queue
        key={channel.streamerId}
        access={`channel=${encodeURIComponent(channel.streamerId)}`}
        title={`${channel.displayName}'s queue`}
        askName={false}
      />
    </>
  );
}

function ModLogin({ features }: { features: ServerFeatures }) {
  return (
    <main className="page" style={{ maxWidth: 420, marginTop: "10vh" }}>
      <h1 style={{ fontSize: 24, margin: "0 0 8px" }}>Moderate a ChatSwarm queue</h1>
      <p className="hint" style={{ fontSize: 15 }}>
        Log in with the account you moderate with. ChatSwarm checks which channels you are a mod in; no link needed.
      </p>
      <div className="home-logins">
        {LOGINS.filter(({ platform }) => features.logins[platform]).map(({ platform, label, color }) => (
          <a
            key={platform}
            className="button primary brand"
            href={`/auth/${platform}?as=mod`}
            style={{ background: color, borderColor: color }}
          >
            {label}
          </a>
        ))}
      </div>
      <ThemeToggle />
    </main>
  );
}

function NoChannels() {
  const logout = async () => {
    await api("POST", "/auth/logout");
    location.reload();
  };
  return (
    <main className="page" style={{ maxWidth: 520, marginTop: "10vh" }}>
      <h1 style={{ fontSize: 22, margin: "0 0 8px" }}>No channels yet</h1>
      <p className="hint" style={{ fontSize: 15 }}>
        You don't moderate any channel that uses ChatSwarm yet. Twitch mods show up automatically. On Kick and YouTube, send any
        message in the streamer's chat while you have your mod badge, or ask the streamer to add you in their dashboard. Then
        reload this page.
      </p>
      <button onClick={logout}>Log in with another account</button> <ThemeToggle />
    </main>
  );
}

createRoot(document.getElementById("root")!).render(
  <ToastProvider>
    {key ? <Queue access={`key=${encodeURIComponent(key)}`} title="ChatSwarm" askName /> : <ModHome />}
  </ToastProvider>,
);
