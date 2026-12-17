import type { ReactNode } from "react";
import { useToast } from "../toast";

export function Card({ step, title, hint, children }: { step?: number; title: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <section className="card">
      <h2>
        {step !== undefined && <span className="step">{step}</span>}
        {title}
      </h2>
      {hint && <p className="hint">{hint}</p>}
      {children}
    </section>
  );
}

/** A read-only value with a Copy button. */
export function CopyField({ value, multiline = false }: { value: string; multiline?: boolean }) {
  const toast = useToast();
  const copy = async () => {
    await navigator.clipboard.writeText(value);
    toast("Copied");
  };
  return (
    <div className="copy">
      {multiline ? <textarea readOnly value={value} /> : <input type="text" readOnly value={value} />}
      <button onClick={copy}>Copy</button>
    </div>
  );
}

/** The start message for the swarm's AI: a big box the streamer can rewrite, copy, or reset. */
export function StartMessage({
  value,
  defaultValue,
  onChange,
}: {
  value: string;
  defaultValue: string;
  onChange: (text: string) => void;
}) {
  const toast = useToast();
  const copy = async () => {
    await navigator.clipboard.writeText(value);
    toast("Copied");
  };
  return (
    <div className="start-message">
      <textarea rows={5} value={value} onChange={(e) => onChange(e.target.value)} aria-label="Start message" />
      <div className="start-message-actions">
        <button className="primary" onClick={copy} disabled={!value.trim()}>
          Copy
        </button>
        {value !== defaultValue && <button onClick={() => onChange(defaultValue)}>Reset to default</button>}
        <span className="muted">Make it yours: change the vibe or add rules for your game. Saved in this browser.</span>
      </div>
    </div>
  );
}

/** One line in a list of connections: name, status and an action. */
export function ConnectionRow({ name, status, action }: { name: string; status?: string | undefined; action: ReactNode }) {
  return (
    <div className="row">
      <span className="grow">{name}</span>
      <span className={status ? "ok" : "muted"}>{status ?? "Not connected"}</span>
      {action}
    </div>
  );
}
