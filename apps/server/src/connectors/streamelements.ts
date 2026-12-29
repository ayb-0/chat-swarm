import { randomUUID } from "node:crypto";
import type { FastifyBaseLogger } from "fastify";
import { keepConnected, type Connector } from "./connector.js";

/**
 * StreamElements tips through Astro, their WebSocket gateway. Works with an
 * OAuth token or with the JWT a streamer pasted; `getToken` is asked on every
 * (re)connect so refreshed tokens are picked up.
 *
 * Real tips arrive on `channel.tips`. Tips a streamer emulates in
 * StreamElements only arrive on `channel.activities`, marked `isMock`; those
 * become test prompts, so streamers can try ChatSwarm without spending money.
 */
export function streamElementsConnector(
  getToken: () => Promise<{ token: string; type: "jwt" | "apikey" | "oauth2" }>,
  log: FastifyBaseLogger,
): Connector {
  let connection: { stop(): void } | undefined;

  return {
    name: "streamelements",
    label: "StreamElements tips",

    async start(onDonation, status) {
      connection = keepConnected(({ opened, closed }) => {
        const socket = new WebSocket("wss://astro.streamelements.com");
        socket.addEventListener("open", async () => {
          opened();
          try {
            const { token, type } = await getToken();
            for (const topic of ["channel.tips", "channel.activities"]) {
              socket.send(JSON.stringify({ type: "subscribe", nonce: randomUUID(), data: { topic, token, token_type: type } }));
            }
          } catch (error) {
            log.warn({ error }, "StreamElements: no token");
            socket.close();
          }
        });

        socket.addEventListener("message", (event) => {
          // A throw inside a socket listener would crash the whole server, so
          // a message we cannot read is logged and skipped.
          try {
            handle(JSON.parse(String(event.data)) as AstroMessage);
          } catch (error) {
            log.warn({ error }, "StreamElements: skipped a message it could not read");
          }
        });

        const handle = (message: AstroMessage) => {
          // The answer to a subscribe: tells whether the token was accepted.
          if (message.type === "response") {
            const topic = (message.data as { topic?: string } | undefined)?.topic;
            if (message.error) {
              log.warn({ error: message.error }, "StreamElements refused the subscription");
              status("error", "StreamElements refused your token. Paste it again in Donation tools.");
            } else {
              log.info(`StreamElements: listening on ${topic}`);
              if (topic === "channel.tips") status("ok");
            }
            return;
          }
          if (message.type !== "message") return;

          if (message.topic === "channel.tips") {
            const { _id, donation } = message.data as TipData;
            onDonation({
              id: _id,
              source: "streamelements",
              viewer: donation.user.username,
              money: { amount: donation.amount, currency: donation.currency.toUpperCase() },
              message: donation.message ?? "",
              receivedAt: new Date(),
            });
          }

          if (message.topic === "channel.activities") {
            const activity = message.data as ActivityData;
            // Real tips are handled above; activities only add the emulated ones.
            if (activity.type !== "tip" || !activity.isMock) return;
            onDonation({
              id: activity._id,
              source: "test",
              viewer: activity.data.displayName ?? activity.data.username,
              money: { amount: 0, currency: "TEST" },
              message: activity.data.message ?? "",
              receivedAt: new Date(),
            });
          }
        };

        socket.addEventListener("close", () => {
          status("connecting", "Reconnecting to StreamElements");
          closed();
        });
        return socket;
      });
    },

    async stop() {
      connection?.stop();
    },
  };
}

interface AstroMessage {
  type: string;
  topic?: string;
  error?: string;
  data?: unknown;
}

interface TipData {
  _id: string;
  donation: { user: { username: string }; amount: number; currency: string; message?: string };
}

interface ActivityData {
  _id: string;
  type: string;
  isMock?: boolean;
  data: { username: string; displayName?: string; message?: string };
}
