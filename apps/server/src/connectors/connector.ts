import type { Donation } from "@chatswarm/core";

/**
 * A live source of donations. Each connector hides one platform's protocol,
 * authentication and reconnects, and reports every donation in the shared
 * `Donation` shape. Adding a platform means adding one connector.
 */
export interface Connector {
  readonly name: string;
  start(onDonation: (donation: Donation) => void): Promise<void>;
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
