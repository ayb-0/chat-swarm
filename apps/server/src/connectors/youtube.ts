import type { ChatMessage } from "../chat/channel.js";
import type { Connector } from "./connector.js";

const API = "https://www.googleapis.com/youtube/v3";

type ChatHandler = (message: ChatMessage) => void;

/**
 * One streamer's YouTube live chat, read by polling their active broadcast.
 * A single poll feeds both Super Chats (as donations) and chat messages (for
 * the chat bot), because YouTube's quota makes polling twice expensive.
 *
 * Tokens need the youtube.readonly scope; `getToken` must return a valid
 * (refreshed) one on every call. Only messages sent after `start` count, so a
 * restart never replays old Super Chats.
 */
export class YouTubeLive implements Connector {
  readonly name = "youtube";
  readonly label = "YouTube Super Chats";
  private chatHandler: ChatHandler | undefined;
  private currentChatId: string | undefined;
  private stopped = false;
  private timer: NodeJS.Timeout | undefined;

  constructor(private readonly getToken: () => Promise<string>) {}

  /** The live chat of the current broadcast, once one is found. */
  get liveChatId(): string | undefined {
    return this.currentChatId;
  }

  onChat(handler: ChatHandler | undefined): void {
    this.chatHandler = handler;
  }

  async start(onDonation: Parameters<Connector["start"]>[0]): Promise<void> {
    this.stopped = false;
    const startedAt = Date.now();
    let pageToken = "";

    const poll = async () => {
      let delay = 5000;
      try {
        this.currentChatId ??= await this.findLiveChatId();
        if (this.currentChatId) {
          const page = await this.get<ChatPage>(
            `/liveChat/messages?liveChatId=${this.currentChatId}&part=snippet,authorDetails&pageToken=${pageToken}`,
          );
          pageToken = page.nextPageToken ?? pageToken;
          delay = Math.max(page.pollingIntervalMillis ?? delay, 2000);

          for (const item of page.items) {
            if (Date.parse(item.snippet.publishedAt) < startedAt) continue;
            const { snippet, authorDetails: author } = item;

            if (snippet.type === "superChatEvent" && snippet.superChatDetails) {
              onDonation({
                id: item.id,
                source: "youtube_superchat",
                viewer: author.displayName,
                money: {
                  amount: Number(snippet.superChatDetails.amountMicros) / 1_000_000,
                  currency: snippet.superChatDetails.currency,
                },
                message: snippet.superChatDetails.userComment ?? "",
                receivedAt: new Date(),
              });
            }
            if (snippet.type === "textMessageEvent" && snippet.displayMessage) {
              this.chatHandler?.({
                user: author.displayName,
                sender: { id: author.channelId, login: author.displayName },
                isModerator: author.isChatModerator || author.isChatOwner,
                text: snippet.displayMessage,
              });
            }
          }
        } else {
          delay = 30_000; // Not live yet.
        }
      } catch {
        // The broadcast may have ended. Look it up again on the next round.
        this.currentChatId = undefined;
        pageToken = "";
        delay = 15_000;
      }
      if (!this.stopped) this.timer = setTimeout(poll, delay);
    };
    void poll();
  }

  async stop(): Promise<void> {
    this.stopped = true;
    clearTimeout(this.timer);
  }

  private async findLiveChatId(): Promise<string | undefined> {
    // broadcastStatus already limits results to the token owner's broadcasts.
    const result = await this.get<{ items: { snippet: { liveChatId?: string } }[] }>(
      "/liveBroadcasts?part=snippet&broadcastStatus=active&broadcastType=all",
    );
    return result.items[0]?.snippet.liveChatId;
  }

  private async get<T>(path: string): Promise<T> {
    const response = await fetch(`${API}${path}`, { headers: { authorization: `Bearer ${await this.getToken()}` } });
    if (!response.ok) throw new Error(`YouTube API ${path.split("?")[0]}: HTTP ${response.status}`);
    return (await response.json()) as T;
  }
}

interface ChatPage {
  nextPageToken?: string;
  pollingIntervalMillis?: number;
  items: {
    id: string;
    snippet: {
      type: string;
      publishedAt: string;
      displayMessage?: string;
      superChatDetails?: { amountMicros: string; currency: string; userComment?: string };
    };
    authorDetails: { channelId: string; displayName: string; isChatModerator: boolean; isChatOwner: boolean };
  }[];
}
