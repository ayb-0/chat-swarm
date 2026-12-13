import type { Donation } from "@chatswarm/core";

/**
 * How a connector tells the dashboard it is doing, beyond starting at all.
 * Connectors that cannot tell need not call it: starting without an error
 * counts as "ok".
 */
export type StatusReport = (state: "ok" | "connecting" | "error", detail?: string) => void;

/**
 * A live source of donations. Each connector hides one platform's protocol,
 * authentication and reconnects, and reports every donation in the shared
 * `Donation` shape. Adding a platform means adding one connector.
 */
export interface Connector {
  readonly name: string;
  /** What the streamer sees on the dashboard, e.g. "Twitch bits". */
  readonly label: string;
  start(onDonation: (donation: Donation) => void, status: StatusReport): Promise<void>;
  stop(): Promise<void>;
}

/**
 * Keeps a connection alive: calls `connect` again with growing delays whenever
 * it ends, until `stop` is called. Used by connectors that hold a socket open.
 */
export function keepConnected(connect: (events: { opened(): void; closed(): void }) => { close(): void }): { stop(): void } {
  let current: { close(): void } | undefined;
  let stopped = false;
  let attempt = 0;
  let timer: NodeJS.Timeout | undefined;

  const open = () => {
    current = connect({
      opened: () => (attempt = 0),
      closed: () => {
        if (stopped) return;
        const delay = Math.min(30_000, 1000 * 2 ** attempt++);
        timer = setTimeout(open, delay);
      },
    });
  };
  open();

  return {
    stop() {
      stopped = true;
      clearTimeout(timer);
      current?.close();
    },
  };
}
