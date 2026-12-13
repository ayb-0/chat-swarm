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
