import { randomUUID } from "node:crypto";
import { ApiClient } from "@twurple/api";
import type { AuthProvider } from "@twurple/auth";
import { EventSubWsListener } from "@twurple/eventsub-ws";
import type { Connector } from "./connector.js";

/**
 * Twitch cheers through EventSub over WebSocket. The auth provider must hold
 * the broadcaster's token with the bits:read scope.
 */
export function twitchConnector(authProvider: AuthProvider, broadcasterId: string): Connector {
  const listener = new EventSubWsListener({ apiClient: new ApiClient({ authProvider }) });

  return {
    name: "twitch",
    label: "Twitch bits",

    async start(onDonation) {
      listener.onChannelCheer(broadcasterId, (cheer) => {
        onDonation({
          // The library does not expose Twitch's message id. The WebSocket
          // transport delivers each event once per connection, so a fresh id is fine.
          id: randomUUID(),
          source: "twitch_bits",
          viewer: cheer.userDisplayName ?? "Anonymous",
          money: { amount: cheer.bits, currency: "BITS" },
          message: cheer.message,
          receivedAt: new Date(),
        });
      });
      listener.start();
    },

    async stop() {
      listener.stop();
    },
  };
}
