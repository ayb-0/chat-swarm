import type { Accounts } from "../accounts.js";
import type { YouTubeLive } from "../connectors/youtube.js";
import type { ChatChannel } from "./channel.js";

/**
 * The ChatSwarm bot on YouTube. Reads chat from the streamer's live chat poll
 * and posts as the bot's YouTube channel, connected by the server owner.
 * Without a bot account it reads nothing and stays quiet.
 */
export class YouTubeBot {
  constructor(private readonly accounts: Accounts) {}

  async name(): Promise<string | null> {
    return (await this.accounts.bot("youtube"))?.login ?? null;
  }

  channel(live: YouTubeLive): ChatChannel {
    return {
      name: "youtube",
      connect: async (onMessage) => {
        const botChannelId = (await this.accounts.bot("youtube"))?.platformUserId;
        live.onChat(({ authorChannelId, ...message }) => {
          if (authorChannelId !== botChannelId) onMessage(message);
        });
      },
      say: async (text) => {
        const token = await this.accounts.botAccessToken("youtube");
        if (!token || !live.liveChatId) return;
        await fetch("https://www.googleapis.com/youtube/v3/liveChat/messages?part=snippet", {
          method: "POST",
          headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
          body: JSON.stringify({
            snippet: { liveChatId: live.liveChatId, type: "textMessageEvent", textMessageDetails: { messageText: text } },
          }),
        });
      },
      disconnect: async () => {
        live.onChat(undefined);
      },
    };
  }
}
