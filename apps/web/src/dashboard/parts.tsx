import type { ReactNode } from "react";
import type { ConnectionStatus } from "@chatswarm/core";
import { useToast } from "../toast";

export function Card({ title, hint, children }: { title: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <section className="card">
      <h2>{title}</h2>
      {hint && <p className="hint">{hint}</p>}
      {children}
    </section>
  );
}

/**
 * Copies `text` when clicked. The text itself is never shown: most of these
 * links hold a secret key, and streamers open this page while they are live.
 */
export function CopyButton({
  text,
  label = "Copy",
  copied = "Copied",
  className = "",
}: {
  text: string;
  label?: string;
  copied?: string;
  className?: string;
}) {
  const toast = useToast();
  const copy = () =>
    navigator.clipboard.writeText(text).then(
      () => toast(copied),
      () => toast("Your browser blocked copying. Click the page and try again."),
    );
  return (
    <button type="button" className={className} onClick={() => void copy()} disabled={!text.trim()}>
      {label}
    </button>
  );
}

/** One line: a name, what it is for, and what you can do with it. */
export function Row({ name, hint, children }: { name: ReactNode; hint?: ReactNode; children: ReactNode }) {
  return (
    <div className="row">
      <span className="grow">
        {name}
        {hint && <span className="row-hint">{hint}</span>}
      </span>
      {children}
    </div>
  );
}

/** One account or tool: whether it works, and a button to connect or disconnect it. */
export function ConnectionRow({
  name,
  account,
  live,
  action,
}: {
  name: string;
  /** Who or what is connected. Undefined when nothing is. */
  account: string | undefined;
  /** How it is doing right now, if known. */
  live: ConnectionStatus | undefined;
  action: ReactNode;
}) {
  const state = account === undefined ? "off" : (live?.state ?? "ok");
  const text = { off: "Not connected", connecting: "Connecting", error: "Needs fixing", ok: account }[
    account === undefined ? "off" : state
  ];
  return (
    <Row name={name} hint={<span className={`state ${state}`}>{text}</span>}>
      {action}
    </Row>
  );
}
