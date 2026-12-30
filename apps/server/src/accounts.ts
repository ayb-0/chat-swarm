import { randomUUID } from "node:crypto";
import { DEFAULT_SETTINGS, type DonationTool, type Platform, type Streamer, type StreamerSettings } from "@chatswarm/core";
import type { Database } from "./db.js";
import type { OAuthName, OAuthProvider, Profile, TokenSet } from "./oauth.js";
import { hashKey, newKey, type Secrets } from "./secrets.js";

/**
 * moderator: the queue as an OBS dock, and its API. Only for the streamer; mods log in instead.
 * overlay:   the OBS overlay. Read-only, harmless if shown on stream.
 * agent:     the MCP endpoint for the streamer's AI.
 */
export type KeyKind = "moderator" | "overlay" | "agent";
export type StreamerKeys = Record<KeyKind, string>;

/** How a donation tool was connected. */
export type ToolCredentials =
  | { kind: "streamlabs-socket"; token: string }
  /** Pasted by the streamer: an overlay token or a JWT. Older rows used "streamelements-jwt". */
  | { kind: "streamelements-token" | "streamelements-jwt"; token: string }
  | { kind: "streamelements-oauth"; tokens: TokenSet };

/** A ready-to-use token for a donation tool's live connection. */
export interface ToolToken {
  token: string;
  type: "socket" | "jwt" | "apikey" | "oauth2";
}

export interface BotAccount {
  platformUserId: string;
  login: string;
}

/**
 * Streamers and everything attached to them: settings, access keys, platform
 * logins and donation tools, plus the ChatSwarm bot account. All secrets are
 * encrypted at rest, and tokens are refreshed here, so callers just ask for a
 * valid token.
 */
export class Accounts {
  /** Every homepage visit asks for these, so they are remembered. Only `setBot` changes them. */
  private readonly botLogins = new Map<Platform, Promise<string | null>>();

  constructor(
    private readonly db: Database,
    private readonly secrets: Secrets,
    private readonly oauth: Partial<Record<OAuthName, OAuthProvider>>,
  ) {}

  /**
   * Called after a platform login. Returns the streamer this account belongs
   * to, creating one on first login. When someone already logged in adds
   * another platform, it is attached to their streamer.
   */
  async login(
    platform: Platform,
    profile: Profile,
    tokens: TokenSet,
    currentStreamerId?: string,
    { asModerator = false } = {},
  ): Promise<string> {
    const [existing] = await this.db.query<{ streamer_id: string }>(
      "SELECT streamer_id FROM platform_accounts WHERE platform = $1 AND platform_user_id = $2",
      [platform, profile.id],
    );
    const streamerId =
      currentStreamerId ?? existing?.streamer_id ?? (await this.create(profile.displayName, { streaming: !asModerator }));

    await this.db.query(
      `INSERT INTO platform_accounts (platform, platform_user_id, streamer_id, login, display_name, tokens)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (platform, platform_user_id)
       DO UPDATE SET streamer_id = $3, login = $4, display_name = $5, tokens = $6`,
      [platform, profile.id, streamerId, profile.login, profile.displayName, this.secrets.encrypt(tokens)],
    );
    return streamerId;
  }

  /** Creates a streamer without a platform login. Used by the development login. */
  async create(displayName: string, { streaming = true } = {}): Promise<string> {
    const id = randomUUID();
    await this.db.query("INSERT INTO streamers (id, display_name, settings, keys, streaming) VALUES ($1, $2, $3, $4, $5)", [
      id,
      displayName,
      DEFAULT_SETTINGS,
      "",
      streaming,
    ]);
    await this.resetKeys(id);
    return id;
  }

  /** A moderator-only account starts using ChatSwarm on their own channel. */
  async startStreaming(streamerId: string): Promise<void> {
    await this.db.query("UPDATE streamers SET streaming = true WHERE id = $1", [streamerId]);
  }

  async get(streamerId: string): Promise<Streamer | undefined> {
    const [row] = await this.db.query<{ display_name: string; settings: StreamerSettings; streaming: boolean }>(
      "SELECT display_name, settings, streaming FROM streamers WHERE id = $1",
      [streamerId],
    );
    if (!row) return undefined;

    const platforms = await this.db.query<{ platform: Platform; platform_user_id: string; login: string; display_name: string }>(
      "SELECT platform, platform_user_id, login, display_name FROM platform_accounts WHERE streamer_id = $1 ORDER BY platform",
      [streamerId],
    );
    const tools = await this.db.query<{ tool: DonationTool }>("SELECT tool FROM donation_tools WHERE streamer_id = $1", [
      streamerId,
    ]);

    return {
      id: streamerId,
      displayName: row.display_name,
      // Merge with defaults so settings added in later versions always exist.
      settings: { ...DEFAULT_SETTINGS, ...row.settings, rules: { ...DEFAULT_SETTINGS.rules, ...row.settings.rules } },
      streaming: row.streaming,
      platforms: platforms.map((p) => ({
        platform: p.platform,
        platformUserId: p.platform_user_id,
        login: p.login,
        displayName: p.display_name,
      })),
      donationTools: tools.map((t) => t.tool),
    };
  }

  async allStreamerIds(): Promise<string[]> {
    return (await this.db.query<{ id: string }>("SELECT id FROM streamers WHERE streaming")).map((row) => row.id);
  }

  async updateSettings(streamerId: string, settings: StreamerSettings): Promise<void> {
    await this.db.query("UPDATE streamers SET settings = $2 WHERE id = $1", [streamerId, settings]);
  }

  async keys(streamerId: string): Promise<StreamerKeys> {
    const [row] = await this.db.query<{ keys: string }>("SELECT keys FROM streamers WHERE id = $1", [streamerId]);
    return this.secrets.decrypt<StreamerKeys>(row!.keys) ?? (await this.resetKeys(streamerId));
  }

  /** Replaces all three keys. Old dock, overlay and agent links stop working. */
  async resetKeys(streamerId: string): Promise<StreamerKeys> {
    const keys: StreamerKeys = { moderator: newKey(), overlay: newKey(), agent: newKey() };
    await this.db.query("DELETE FROM streamer_keys WHERE streamer_id = $1", [streamerId]);
    for (const [kind, key] of Object.entries(keys)) {
      await this.db.query("INSERT INTO streamer_keys (key_hash, streamer_id, kind) VALUES ($1, $2, $3)", [
        hashKey(key),
        streamerId,
        kind,
      ]);
    }
    await this.db.query("UPDATE streamers SET keys = $2 WHERE id = $1", [streamerId, this.secrets.encrypt(keys)]);
    return keys;
  }

  async findByKey(key: string): Promise<{ streamerId: string; kind: KeyKind } | undefined> {
    const [row] = await this.db.query<{ streamer_id: string; kind: KeyKind }>(
      "SELECT streamer_id, kind FROM streamer_keys WHERE key_hash = $1",
      [hashKey(key)],
    );
    return row && { streamerId: row.streamer_id, kind: row.kind };
  }

  async disconnectPlatform(streamerId: string, platform: Platform): Promise<void> {
    await this.db.query("DELETE FROM platform_accounts WHERE streamer_id = $1 AND platform = $2", [streamerId, platform]);
  }

  /**
   * A valid access token for a platform account, refreshed and saved first if
   * it expires within the next minute.
   */
  async accessToken(platform: Platform, platformUserId: string): Promise<string> {
    const tokens = await this.tokens(platform, platformUserId);
    const fresh = await this.refreshIfNeeded(platform, tokens);
    if (fresh !== tokens) await this.saveTokens(platform, platformUserId, fresh);
    return fresh.accessToken;
  }

  async tokens(platform: Platform, platformUserId: string): Promise<TokenSet> {
    const [row] = await this.db.query<{ tokens: string }>(
      "SELECT tokens FROM platform_accounts WHERE platform = $1 AND platform_user_id = $2",
      [platform, platformUserId],
    );
    const tokens = row && this.secrets.decrypt<TokenSet>(row.tokens);
    if (!tokens) throw new Error(`No usable ${platform} login for ${platformUserId}; log in again`);
    return tokens;
  }

  async saveTokens(platform: Platform, platformUserId: string, tokens: TokenSet): Promise<void> {
    await this.db.query("UPDATE platform_accounts SET tokens = $3 WHERE platform = $1 AND platform_user_id = $2", [
      platform,
      platformUserId,
      this.secrets.encrypt(tokens),
    ]);
  }

  async setDonationTool(streamerId: string, tool: DonationTool, credentials: ToolCredentials): Promise<void> {
    await this.db.query(
      `INSERT INTO donation_tools (streamer_id, tool, secret) VALUES ($1, $2, $3)
       ON CONFLICT (streamer_id, tool) DO UPDATE SET secret = $3`,
      [streamerId, tool, this.secrets.encrypt(credentials)],
    );
  }

  async removeDonationTool(streamerId: string, tool: DonationTool): Promise<void> {
    await this.db.query("DELETE FROM donation_tools WHERE streamer_id = $1 AND tool = $2", [streamerId, tool]);
  }

  /** The streaming account behind a public channel name, e.g. twitch/xqc. */
  async findChannel(platform: Platform, login: string): Promise<{ streamerId: string; displayName: string } | undefined> {
    const [row] = await this.db.query<{ streamer_id: string; display_name: string }>(
      `SELECT p.streamer_id, p.display_name FROM platform_accounts p JOIN streamers s ON s.id = p.streamer_id
       WHERE p.platform = $1 AND lower(p.login) = lower($2) AND s.streaming`,
      [platform, login],
    );
    return row && { streamerId: row.streamer_id, displayName: row.display_name };
  }

  /** A token for the tool's live connection, refreshing OAuth tokens when needed. */
  async donationToolToken(streamerId: string, tool: DonationTool): Promise<ToolToken | undefined> {
    const [row] = await this.db.query<{ secret: string }>(
      "SELECT secret FROM donation_tools WHERE streamer_id = $1 AND tool = $2",
      [streamerId, tool],
    );
    if (!row) return undefined;

    const credentials = this.secrets.decrypt<ToolCredentials>(row.secret);
    if (!credentials) return undefined;
    switch (credentials.kind) {
      case "streamlabs-socket":
        return { token: credentials.token, type: "socket" };
      case "streamelements-token":
      case "streamelements-jwt":
        return { token: credentials.token, type: isJwt(credentials.token) ? "jwt" : "apikey" };
      case "streamelements-oauth": {
        const fresh = await this.refreshIfNeeded("streamelements", credentials.tokens);
        if (fresh !== credentials.tokens)
          await this.setDonationTool(streamerId, tool, { kind: "streamelements-oauth", tokens: fresh });
        return { token: fresh.accessToken, type: "oauth2" };
      }
    }
  }

  /** A ChatSwarm bot account, connected once per platform by the server owner. */
  async setBot(platform: Platform, profile: Profile, tokens: TokenSet): Promise<void> {
    await this.db.query(
      `INSERT INTO bot_accounts (platform, platform_user_id, login, tokens) VALUES ($1, $2, $3, $4)
       ON CONFLICT (platform) DO UPDATE SET platform_user_id = $2, login = $3, tokens = $4`,
      [platform, profile.id, profile.login, this.secrets.encrypt(tokens)],
    );
    this.botLogins.delete(platform);
  }

  /** The bot account's name, or null if none is connected. */
  botLogin(platform: Platform): Promise<string | null> {
    let login = this.botLogins.get(platform);
    if (!login) {
      login = this.bot(platform).then((bot) => bot?.login ?? null);
      this.botLogins.set(platform, login);
      login.catch(() => this.botLogins.delete(platform));
    }
    return login;
  }

  async bot(platform: Platform): Promise<(BotAccount & { tokens: TokenSet }) | undefined> {
    const [row] = await this.db.query<{ platform_user_id: string; login: string; tokens: string }>(
      "SELECT platform_user_id, login, tokens FROM bot_accounts WHERE platform = $1",
      [platform],
    );
    const tokens = row && this.secrets.decrypt<TokenSet>(row.tokens);
    return tokens && { platformUserId: row.platform_user_id, login: row.login, tokens };
  }

  async saveBotTokens(platform: Platform, tokens: TokenSet): Promise<void> {
    await this.db.query("UPDATE bot_accounts SET tokens = $2 WHERE platform = $1", [platform, this.secrets.encrypt(tokens)]);
  }

  /** A valid access token for a bot account, refreshed first when needed. Undefined if no bot is connected. */
  async botAccessToken(platform: Platform): Promise<string | undefined> {
    const bot = await this.bot(platform);
    if (!bot) return undefined;
    const fresh = await this.refreshIfNeeded(`${platform}_bot`, bot.tokens);
    if (fresh !== bot.tokens) await this.saveBotTokens(platform, fresh);
    return fresh.accessToken;
  }

  /** Returns the same object when no refresh was needed. */
  private async refreshIfNeeded(provider: OAuthName, tokens: TokenSet): Promise<TokenSet> {
    const oauth = this.oauth[provider];
    if (!oauth || !tokens.expiresAt || tokens.expiresAt > Date.now() + 60_000) return tokens;
    return oauth.refresh(tokens);
  }
}

/** A JWT has three dot-separated parts; a StreamElements overlay token does not. */
function isJwt(token: string): boolean {
  return token.split(".").length === 3;
}
