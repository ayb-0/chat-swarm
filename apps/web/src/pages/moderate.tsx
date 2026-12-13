import { useState } from "react";
import { createRoot } from "react-dom/client";
import type { Prompt, PromptStatus } from "@chatswarm/core";
import { api } from "../api";
import { useLiveQueue } from "../queue/use-live-queue";
import { ThemeToggle } from "../theme";
import { ToastProvider, useAction } from "../toast";
import "../styles.css";

const key = new URLSearchParams(location.search).get("key") ?? "";
const SETTLED: PromptStatus[] = ["done", "failed", "skipped", "undone"];

/** Buttons each status gets. */
const ACTIONS: Partial<Record<PromptStatus, { action: "approve" | "skip" | "undo"; label: string; className?: string }[]>> = {
  pending: [
    { action: "approve", label: "Approve", className: "good" },
    { action: "skip", label: "Skip" },
  ],
  approved: [{ action: "skip", label: "Skip" }],
  done: [{ action: "undo", label: "Undo" }],
};

/** The queue for moderators and the streamer. Also used as an OBS dock, so it stays compact. */
function Queue() {
  const { prompts, paused, connected } = useLiveQueue(key);
  const [name, setName] = useState(() => readName());
  const run = useAction();

  const post = (path: string) =>
    run(() => api("POST", `${path}?key=${encodeURIComponent(key)}`, { moderator: name.trim() || "moderator" }));
  const panic = () =>
    confirm("Pause the swarm and skip everything waiting? An AI that is building right now keeps going until you stop it.") &&
    post("/api/queue/panic");

  return (
    <main className="page" style={{ padding: 12 }}>
      <header className="page-header" style={{ flexWrap: "wrap", gap: 8, marginBottom: 8 }}>
        <h1 style={{ fontSize: 16 }}>ChatSwarm</h1>
        <input
          type="text"
          placeholder="Your name"
          aria-label="Your name for the moderator log"
          maxLength={50}
          style={{ width: 110 }}
          value={name}
          onChange={(e) => (setName(e.target.value), saveName(e.target.value))}
        />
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
        <PromptCard key={prompt.id} prompt={prompt} onAction={(action) => post(`/api/queue/${prompt.id}/${action}`)} />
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

createRoot(document.getElementById("root")!).render(
  <ToastProvider>
    <Queue />
  </ToastProvider>,
);
