import type { Accounts } from "../accounts.js";
import type { KickWebhooks } from "../connectors/kick.js";
import type { ChatChannel } from "./channel.js";

/**
 * The ChatSwarm bot on Kick. Reads chat through Kick's webhooks (the streamer's
 * connection subscribes to them) and posts as the bot account connected by the
 * server owner. Without a bot account it reads nothing and stays quiet.
 */
export class KickBot {
  constructor(
    private readonly accounts: Accounts,
    private readonly webhooks: KickWebhooks,
  ) {}

  async name(): Promise<string | null> {
    return (await this.accounts.bot("kick"))?.login ?? null;
  }

  channel(broadcasterUserId: number): ChatChannel {
    let stopListening: (() => void) | undefined;
    return {
      name: "kick",
      connect: async (onMessage) => {
        const botId = Number((await this.accounts.bot("kick"))?.platformUserId);
        stopListening = this.webhooks.listenToChat(broadcasterUserId, ({ senderId, ...message }) => {
          if (senderId !== botId) onMessage(message);
        });
      },
      say: async (text) => {
        const token = await this.accounts.botAccessToken("kick");
        if (!token) return;
        await fetch("https://api.kick.com/public/v1/chat", {
          method: "POST",
          headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
          body: JSON.stringify({ type: "user", broadcaster_user_id: broadcasterUserId, content: text }),
        });
      },
      disconnect: async () => {
        stopListening?.();
      },
    };
  }
}
