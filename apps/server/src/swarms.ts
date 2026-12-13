import { RefreshingAuthProvider } from "@twurple/auth";
import type { FastifyBaseLogger } from "fastify";
import type { Platform, Streamer } from "@chatswarm/core";
import type { Accounts } from "./accounts.js";
import { ChatBot } from "./chat/bot.js";
import type { ChatChannel } from "./chat/channel.js";
import type { Bots } from "./chat/bots.js";
import type { Connector } from "./connectors/connector.js";
import { kickConnector, type KickWebhooks } from "./connectors/kick.js";
import { streamElementsConnector } from "./connectors/streamelements.js";
import { streamlabsConnector } from "./connectors/streamlabs.js";
import { twitchConnector } from "./connectors/twitch.js";
import { twitchModeratorSync } from "./connectors/twitch-moderators.js";
import { YouTubeLive } from "./connectors/youtube.js";
import type { Database } from "./db.js";
import type { Moderators } from "./moderators.js";
import type { ClientCredentials } from "./oauth.js";
import { postgresPromptStore } from "./prompt-store.js";
import { PromptQueue, type SafetyCheck } from "./queue.js";

/** One streamer's live ChatSwarm: their queue plus the connections that feed it. */
export interface Swarm {
  readonly streamerId: string;
  readonly queue: PromptQueue;
}

export interface SwarmDependencies {
  db: Database;
  accounts: Accounts;
  moderators: Moderators;
  safety: SafetyCheck;
  kickWebhooks: KickWebhooks;
  twitchClient: ClientCredentials | undefined;
  bots: Bots;
  log: FastifyBaseLogger;
}

/**
 * Runs a Swarm for every streamer. Queues live as long as the server; the
 * connections around them (platforms, donation tools, chat bot) are rebuilt
 * with `reload` whenever a streamer changes accounts or settings.
 */
export class Swarms {
  private readonly running = new Map<string, Running>();

  constructor(private readonly deps: SwarmDependencies) {}

  async startAll(): Promise<void> {
    for (const id of await this.deps.accounts.allStreamerIds()) {
      await this.reload(id).catch((error: unknown) => this.deps.log.error({ error, streamerId: id }, "Could not start swarm"));
    }
  }

  /** The streamer's swarm, started on first use. */
  async get(streamerId: string): Promise<Swarm> {
    return this.running.get(streamerId) ?? (await this.reload(streamerId));
  }

  /** Reconnects everything for a streamer with their latest accounts and settings. */
  async reload(streamerId: string): Promise<Swarm> {
    const streamer = await this.deps.accounts.get(streamerId);
    if (!streamer) throw new Error(`Unknown streamer ${streamerId}`);

    let running = this.running.get(streamerId);
    if (running) {
      await running.disconnect();
    } else {
      running = await this.open(streamer);
      this.running.set(streamerId, running);
    }
    running.streamer = streamer;
    await running.connect(await this.buildConnections(streamer));
    return running;
  }

  /** Reconnects every running swarm, e.g. after the ChatSwarm bot account changed. */
  async reloadAll(): Promise<void> {
    for (const id of this.running.keys()) await this.reload(id);
  }

  async stopAll(): Promise<void> {
    await Promise.all([...this.running.values()].map((running) => running.disconnect()));
  }

  private async open(streamer: Streamer): Promise<Running> {
    const { db, safety, log } = this.deps;
    let running: Running;
    const queue = await PromptQueue.open({
      store: postgresPromptStore(db, streamer.id),
      safety,
      settings: () => running.streamer.settings,
      onError: (error) => log.error({ error, streamerId: streamer.id }, "Could not save prompt"),
    });
    running = new Running(streamer, queue, log);
    return running;
  }

  private async buildConnections(streamer: Streamer): Promise<Connections> {
    const { accounts, moderators, kickWebhooks, twitchClient, bots, log } = this.deps;
    const connectors: Connector[] = [];
    const chats: ChatChannel[] = [];
    // Moderator-only accounts have nothing to listen to.
    if (!streamer.streaming) return { connectors, chats };

    const chatBot = streamer.settings.chatBot;
    const addChat = (channel: ChatChannel, platform: Platform, broadcasterId: string) =>
      chats.push(this.learnModerators(channel, streamer.id, platform, broadcasterId));

    for (const account of streamer.platforms) {
      const token = () => accounts.accessToken(account.platform, account.platformUserId);
      if (account.platform === "twitch" && twitchClient) {
        const auth = await this.twitchAuth(account.platformUserId, twitchClient);
        connectors.push(twitchConnector(auth, account.platformUserId));
        connectors.push(
          twitchModeratorSync(
            auth,
            account.platformUserId,
            (users) => moderators.syncFromPlatform(streamer.id, "twitch", users),
            log.child({ streamerId: streamer.id }),
          ),
        );
        if (chatBot && bots.twitch) addChat(bots.twitch.channel(account.login), "twitch", account.platformUserId);
      }
      if (account.platform === "youtube") {
        const live = new YouTubeLive(token);
        connectors.push(live);
        if (chatBot && bots.youtube) addChat(bots.youtube.channel(live), "youtube", account.platformUserId);
      }
      if (account.platform === "kick") {
        const broadcasterId = Number(account.platformUserId);
        connectors.push(kickConnector(kickWebhooks, broadcasterId, token));
        if (chatBot && bots.kick) addChat(bots.kick.channel(broadcasterId), "kick", account.platformUserId);
      }
    }

    for (const tool of streamer.donationTools) {
      const token = () => accounts.donationToolToken(streamer.id, tool);
      if (tool === "streamlabs") {
        const socketToken = (await token())?.token;
        if (socketToken) connectors.push(streamlabsConnector(socketToken));
      } else {
        connectors.push(
          streamElementsConnector(
            async () => {
              const found = await token();
              if (!found || found.type === "socket") throw new Error("StreamElements is not connected");
              return { token: found.token, type: found.type };
            },
            this.deps.log.child({ streamerId: streamer.id }),
          ),
        );
      }
    }

    return { connectors, chats };
  }

  /** Passes chat through unchanged, noting who has a moderator badge on the way. The streamer is not their own mod. */
  private learnModerators(channel: ChatChannel, streamerId: string, platform: Platform, broadcasterId: string): ChatChannel {
    const { moderators, log } = this.deps;
    return {
      ...channel,
      connect: (onMessage) =>
        channel.connect((message) => {
          if (message.sender.id !== broadcasterId) {
            moderators
              .seenInChat(streamerId, platform, message.sender, message.isModerator)
              .catch((error: unknown) => log.warn({ error, streamerId }, "Could not update moderators"));
          }
          onMessage(message);
        }),
    };
  }

  /** For reading cheers and moderators. Twurple refreshes the token itself; this saves each refreshed one. */
  private async twitchAuth(userId: string, client: ClientCredentials): Promise<RefreshingAuthProvider> {
    const { accounts } = this.deps;
    const tokens = await accounts.tokens("twitch", userId);
    const auth = new RefreshingAuthProvider(client);
    auth.onRefresh((_userId, fresh) => {
      void accounts.saveTokens("twitch", userId, {
        accessToken: fresh.accessToken,
        ...(fresh.refreshToken ? { refreshToken: fresh.refreshToken } : {}),
        ...(fresh.expiresIn ? { expiresAt: fresh.obtainmentTimestamp + fresh.expiresIn * 1000 } : {}),
        scope: fresh.scope,
      });
    });
    auth.addUser(userId, {
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken ?? null,
      expiresIn: tokens.expiresAt ? Math.max(0, Math.floor((tokens.expiresAt - Date.now()) / 1000)) : null,
      obtainmentTimestamp: Date.now(),
      scope: tokens.scope ?? [],
    });
    return auth;
  }
}

interface Connections {
  connectors: Connector[];
  chats: ChatChannel[];
}

class Running implements Swarm {
  private connections: Connections = { connectors: [], chats: [] };
  private bot: ChatBot | undefined;

  constructor(
    public streamer: Streamer,
    public readonly queue: PromptQueue,
    private readonly log: FastifyBaseLogger,
  ) {}

  get streamerId(): string {
    return this.streamer.id;
  }

  /** A failing platform is logged and skipped; the others keep working. */
  async connect(connections: Connections): Promise<void> {
    this.connections = connections;
    for (const connector of connections.connectors) {
      await connector
        .start((donation) => {
          this.queue.receive(donation).catch((error: unknown) => this.log.error({ error }, "Could not handle donation"));
        })
        .catch((error: unknown) =>
          this.log.warn({ error, streamerId: this.streamerId, connector: connector.name }, "Connector failed to start"),
        );
    }
    this.bot = new ChatBot(this.queue, connections.chats, this.streamer.settings.rules.keyword);
    await this.bot
      .start()
      .catch((error: unknown) => this.log.warn({ error, streamerId: this.streamerId }, "Chat bot failed to start"));
  }

  async disconnect(): Promise<void> {
    await this.bot?.stop().catch(() => {});
    await Promise.all(this.connections.connectors.map((connector) => connector.stop().catch(() => {})));
    this.connections = { connectors: [], chats: [] };
  }
}
