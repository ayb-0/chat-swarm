import { RefreshingAuthProvider } from "@twurple/auth";
import { ChatClient } from "@twurple/chat";
import type { FastifyBaseLogger } from "fastify";
import type { Accounts } from "../accounts.js";
import type { ClientCredentials } from "../oauth.js";
import type { ChatChannel, ChatMessage } from "./channel.js";

/**
 * The ChatSwarm bot on Twitch: one bot account, connected once by the server
 * owner, that joins every streamer's chat over a single connection.
 *
 * Channels can be handed out before a bot account exists; they simply stay
 * quiet until `reload` connects one. Streamers should /mod the bot so Twitch
 * gives it higher message limits.
 */
export class TwitchBot {
  private client: ChatClient | undefined;
  private readonly handlers = new Map<string, (message: ChatMessage) => void>();

  constructor(
    private readonly accounts: Accounts,
    private readonly app: ClientCredentials,
    private readonly log: FastifyBaseLogger,
  ) {}

  /** (Re)connects with the bot account stored in Accounts, keeping all joined channels. */
  async reload(): Promise<void> {
    this.client?.quit();
    this.client = undefined;

    const bot = await this.accounts.bot("twitch");
    if (!bot) return;

    const auth = new RefreshingAuthProvider(this.app);
    auth.onRefresh((_userId, fresh) => {
      void this.accounts.saveBotTokens("twitch", {
        accessToken: fresh.accessToken,
        ...(fresh.refreshToken ? { refreshToken: fresh.refreshToken } : {}),
        scope: fresh.scope,
      });
    });
    auth.addUser(
      bot.platformUserId,
      {
        accessToken: bot.tokens.accessToken,
        refreshToken: bot.tokens.refreshToken ?? null,
        expiresIn: 0,
        obtainmentTimestamp: 0,
        scope: bot.tokens.scope ?? [],
      },
      ["chat"],
    );

    const client = new ChatClient({ authProvider: auth, channels: () => [...this.handlers.keys()] });
    client.onMessage((channel, _user, text, message) => {
      const { displayName, userId, userName, isMod, isBroadcaster } = message.userInfo;
      this.handlers.get(normalize(channel))?.({
        user: displayName,
        sender: { id: userId, login: userName },
        isModerator: isMod || isBroadcaster,
        text,
      });
    });
    client.connect();
    this.client = client;
    this.log.info(`Twitch bot connected as ${bot.login}`);
  }

  async name(): Promise<string | null> {
    return (await this.accounts.bot("twitch"))?.login ?? null;
  }

  /** The chat of one streamer, as seen by the bot. */
  channel(login: string): ChatChannel {
    const channel = normalize(login);
    return {
      name: "twitch",
      connect: async (onMessage) => {
        this.handlers.set(channel, onMessage);
        await this.client?.join(channel).catch((error: unknown) => this.log.warn({ error, channel }, "Bot could not join"));
      },
      say: async (text) => {
        await this.client?.say(channel, text);
      },
      disconnect: async () => {
        this.handlers.delete(channel);
        this.client?.part(channel);
      },
    };
  }

  stop(): void {
    this.client?.quit();
  }
}

function normalize(channel: string): string {
  return channel.replace(/^#/, "").toLowerCase();
}
