import type { FastifyBaseLogger } from "fastify";
import { keepConnected, type Connector } from "./connector.js";
import { openSocketIoV3 } from "./socket-io-v3.js";

/**
 * Streamlabs tips through their Socket API. The socket token comes from
 * connecting Streamlabs in the dashboard.
 *
 * Bits and other Twitch events that Streamlabs relays are ignored because the
 * Twitch connector receives them directly.
 */
export function streamlabsConnector(socketToken: string, log: FastifyBaseLogger): Connector {
  let connection: { stop(): void } | undefined;

  return {
    name: "streamlabs",
    label: "Streamlabs tips",

    async start(onDonation, status) {
      connection = keepConnected(({ opened, closed }) =>
        openSocketIoV3(`wss://sockets.streamlabs.com/?token=${encodeURIComponent(socketToken)}`, {
          opened: () => (opened(), status("ok")),
          closed: () => (status("connecting", "Reconnecting to Streamlabs"), closed()),
          invalid: (error) => log.warn({ error }, "Streamlabs: skipped a message it could not read"),
          event(name, data) {
            const event = data as StreamlabsEvent;
            if (name !== "event" || event.type !== "donation" || event.for) return;
            for (const tip of event.message) {
              onDonation({
                id: String(tip._id ?? tip.id),
                source: "streamlabs",
                viewer: tip.name,
                money: { amount: Number(tip.amount), currency: tip.currency.toUpperCase() },
                message: tip.message ?? "",
                receivedAt: new Date(),
              });
            }
          },
        }),
      );
    },

    async stop() {
      connection?.stop();
    },
  };
}

interface StreamlabsEvent {
  type: string;
  /** Set for events relayed from other platforms (e.g. "twitch_account"). Absent for tips. */
  for?: string;
  message: StreamlabsTip[];
}

interface StreamlabsTip {
  id?: number | string;
  _id?: string;
  name: string;
  amount: number | string;
  currency: string;
  message?: string;
}
