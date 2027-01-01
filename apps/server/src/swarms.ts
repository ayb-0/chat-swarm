import { RefreshingAuthProvider } from "@twurple/auth";
import type { FastifyBaseLogger } from "fastify";
import type { ConnectionStatus, Platform, Streamer } from "@chatswarm/core";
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
  /** How each connection is doing, for the dashboard. */
  status(): ConnectionStatus[];
  /** The streamer's AI asked for work; it counts as connected for a while after. */
  agentSeen(): void;
  /** Whether the streamer's AI is there to pick up approved ideas and undos. Without it they wait. */
  agentConnected(): boolean;
}

const PLATFORM_LABELS: Record<Platform, string> = { twitch: "Twitch", youtube: "YouTube", kick: "Kick" };
/** The AI long-polls every 50 seconds, so a gap longer than this means it stopped. */
const AGENT_TIMEOUT_MS = 2 * 60_000;
/** The same while it works on an idea: big ones take a while. */
const AGENT_BUILD_TIMEOUT_MS = 30 * 60_000;

export interface SwarmDependencies {
  db: Database;
  accounts: Accounts;
  moderators: Moderators;
  safety: SafetyCheck;
  kickWebhooks: KickWebhooks;
  twitchClient: ClientCredentials | undefined;
  bots: Bots;
  /** For links to the streamer's public page. */
  publicUrl: string;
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

  /** Every swarm that runs now, for the admin page. */
  all(): Swarm[] {
    return [...this.running.values()];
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

  /**
   * Applies new settings without dropping any connection, so a rules change
   * mid-stream cannot lose a cheer: the queue and the chat bot read settings
   * live. Only turning the chat bot on or off reconnects.
   */
  async settingsChanged(streamerId: string): Promise<void> {
    const running = this.running.get(streamerId);
    const streamer = await this.deps.accounts.get(streamerId);
    if (!running || !streamer) return void (await this.get(streamerId));
    const chatBotToggled = running.streamer.settings.chatBot !== streamer.settings.chatBot;
    running.streamer = streamer;
    if (chatBotToggled) await this.reload(streamerId);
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
    const chatStatus: ConnectionStatus[] = [];
    // Moderator-only accounts have nothing to listen to.
    if (!streamer.streaming) return { connectors, chats, chatStatus };

    const chatBot = streamer.settings.chatBot;
    const addChat = (channel: ChatChannel | false | undefined, platform: Platform, broadcasterId: string) => {
      const status: ConnectionStatus = { id: `${platform}-bot`, label: `${PLATFORM_LABELS[platform]} chat bot`, state: "off" };
      if (!chatBot) status.detail = "Turned off in Price and rules.";
      else if (!channel) {
        status.state = "error";
        status.detail = "This server has no ChatSwarm bot for this platform yet. Mods can still use the queue.";
      } else {
        status.state = "connecting";
        chats.push(this.learnModerators(channel, streamer.id, platform, broadcasterId));
      }
      chatStatus.push(status);
    };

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
        addChat(chatBot && bots.twitch?.channel(account.login), "twitch", account.platformUserId);
      }
      if (account.platform === "youtube") {
        const live = new YouTubeLive(token);
        connectors.push(live);
        addChat(chatBot && bots.youtube?.channel(live), "youtube", account.platformUserId);
      }
      if (account.platform === "kick") {
        const broadcasterId = Number(account.platformUserId);
        connectors.push(kickConnector(kickWebhooks, broadcasterId, token));
        addChat(chatBot && bots.kick?.channel(broadcasterId), "kick", account.platformUserId);
      }
    }

    for (const tool of streamer.donationTools) {
      const token = () => accounts.donationToolToken(streamer.id, tool);
      if (tool === "streamlabs") {
        const socketToken = (await token())?.token;
        if (socketToken) connectors.push(streamlabsConnector(socketToken, log.child({ streamerId: streamer.id })));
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

    const pageUrls = Object.fromEntries(
      streamer.platforms.map(({ platform, login }) => [platform, `${this.deps.publicUrl}/${platform}/${login.toLowerCase()}`]),
    );
    return { connectors, chats, chatStatus, pageUrls };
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
  /** One entry per platform the streamer connected, whether or not a bot could join. */
  chatStatus: ConnectionStatus[];
  /** The streamer's public page per platform, for the bot to link in that platform's chat. */
  pageUrls?: Partial<Record<Platform, string>>;
}

class Running implements Swarm {
  private connections: Connections = { connectors: [], chats: [], chatStatus: [] };
  private bot: ChatBot | undefined;
  private readonly statuses = new Map<string, ConnectionStatus>();
  private agentLastSeen: number | undefined;

  constructor(
    public streamer: Streamer,
    public readonly queue: PromptQueue,
    private readonly log: FastifyBaseLogger,
  ) {}

  get streamerId(): string {
    return this.streamer.id;
  }

  status(): ConnectionStatus[] {
    return [...this.statuses.values(), this.agentStatus()];
  }

  agentSeen(): void {
    this.agentLastSeen = Date.now();
  }

  agentConnected(): boolean {
    return this.agentStatus().state === "ok";
  }

  /** A failing platform is logged and shown on the dashboard; the others keep working. */
  async connect(connections: Connections): Promise<void> {
    this.connections = connections;
    this.statuses.clear();
    for (const connector of connections.connectors) {
      const set = (state: ConnectionStatus["state"], detail?: string) =>
        this.statuses.set(connector.name, { id: connector.name, label: connector.label, state, ...(detail ? { detail } : {}) });
      set("connecting");
      await connector
        .start((donation) => {
          this.queue.receive(donation).catch((error: unknown) => this.log.error({ error }, "Could not handle donation"));
        }, set)
        .then(() => {
          if (this.statuses.get(connector.name)?.state === "connecting") set("ok");
        })
        .catch((error: unknown) => {
          this.log.warn({ error, streamerId: this.streamerId, connector: connector.name }, "Connector failed to start");
          set("error", shortError(error));
        });
    }

    for (const status of connections.chatStatus) this.statuses.set(status.id, status);
    this.bot = new ChatBot(
      this.queue,
      connections.chats,
      () => this.streamer.settings.rules.keyword,
      connections.pageUrls,
      () => this.agentConnected(),
    );
    const botState = await this.bot.start().then(
      () => ({ state: "ok" as const }),
      (error: unknown) => {
        this.log.warn({ error, streamerId: this.streamerId }, "Chat bot failed to start");
        return { state: "error" as const, detail: shortError(error) };
      },
    );
    for (const status of connections.chatStatus) {
      if (status.state === "connecting") this.statuses.set(status.id, { ...status, ...botState });
    }
  }

  async disconnect(): Promise<void> {
    await this.bot?.stop().catch(() => {});
    await Promise.all(this.connections.connectors.map((connector) => connector.stop().catch(() => {})));
    await this.queue.flush();
    this.connections = { connectors: [], chats: [], chatStatus: [] };
  }

  private agentStatus(): ConnectionStatus {
    const status = { id: "ai", label: "Chat's AI" };
    if (this.agentLastSeen === undefined)
      return { ...status, state: "off", detail: "Not connected yet. See Chat's AI on the dashboard." };
    const ago = Date.now() - this.agentLastSeen;
    // It does not call in while it builds, so silence with an idea in hand is normal for a while.
    const idea = this.queue.inProgress();
    if (idea && ago < AGENT_BUILD_TIMEOUT_MS) return { ...status, state: "ok", detail: `Working on #${idea.number}.` };
    if (ago < AGENT_TIMEOUT_MS) {
      return this.queue.isPaused()
        ? { ...status, state: "ok", detail: "The swarm is paused. Resume it in your queue." }
        : { ...status, state: "ok" };
    }
    return { ...status, state: "off", detail: `Last seen ${Math.round(ago / 60_000)} minutes ago.` };
  }
}

/** Errors from platform libraries can be long; the dashboard needs the gist. */
function shortError(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error);
  return text.length > 160 ? `${text.slice(0, 157)}...` : text;
}
