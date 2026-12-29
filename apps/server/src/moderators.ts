import type { ModChannel, Moderator, ModeratorSource, Platform } from "@chatswarm/core";
import type { Database } from "./db.js";

/** A chat user or platform account, as far as moderation cares. */
export interface PlatformUser {
  id: string;
  login: string;
}

/**
 * Who may moderate whose queue. Mods are learned from the platforms
 * themselves, so a streamer never shares a link: someone unmodded on Twitch
 * or Kick loses access on their own. A ChatSwarm account matches a moderator
 * through any of its platform logins.
 *
 * Mods added by hand are only removed by hand; the platforms never override
 * the streamer's own choice.
 */
export class Moderators {
  /** Moderators learned from chat or the platform, per streamer, so chat messages from regular viewers never touch the database. */
  private readonly known = new Map<string, Promise<Set<string>>>();

  /**
   * The platform list each streamer had at the last sync. Syncs run around the clock, and the
   * database can only go to sleep (and stay free) if an unchanged list does not touch it.
   */
  private readonly synced = new Map<string, string>();

  constructor(private readonly db: Database) {}

  /** Called for every chat message. Keeps the list in step with the badges people actually have. */
  async seenInChat(streamerId: string, platform: Platform, user: PlatformUser, isModerator: boolean): Promise<void> {
    const known = await this.knownFor(streamerId);
    const key = `${platform}:${user.login.toLowerCase()}`;
    if (isModerator === known.has(key)) return;

    if (isModerator) {
      await this.upsert(streamerId, platform, user, "chat");
      known.add(key);
    } else {
      await this.db.query(
        "DELETE FROM moderators WHERE streamer_id = $1 AND platform = $2 AND login = $3 AND source <> 'manual'",
        [streamerId, platform, user.login.toLowerCase()],
      );
      this.known.delete(streamerId);
      this.synced.delete(`${streamerId}:${platform}`);
    }
  }

  /** Replaces what the platform said last time with its current moderator list. */
  async syncFromPlatform(streamerId: string, platform: Platform, users: PlatformUser[]): Promise<void> {
    const key = `${streamerId}:${platform}`;
    const list = JSON.stringify(users.map((user) => [user.id, user.login.toLowerCase()]).sort());
    if (this.synced.get(key) === list) return;

    const logins = users.map((user) => user.login.toLowerCase());
    await this.db.query(
      "DELETE FROM moderators WHERE streamer_id = $1 AND platform = $2 AND source = 'platform' AND NOT (login = ANY($3))",
      [streamerId, platform, logins],
    );
    for (const user of users) await this.upsert(streamerId, platform, user, "platform");
    this.known.delete(streamerId);
    this.synced.set(key, list);
  }

  async add(streamerId: string, platform: Platform, login: string): Promise<void> {
    await this.db.query(
      `INSERT INTO moderators (streamer_id, platform, login, source) VALUES ($1, $2, $3, 'manual')
       ON CONFLICT (streamer_id, platform, login) DO UPDATE SET source = 'manual'`,
      [streamerId, platform, normalizeLogin(login)],
    );
    this.known.delete(streamerId);
  }

  /** The platform or chat may add them back if they are still a moderator there. */
  async remove(streamerId: string, platform: Platform, login: string): Promise<void> {
    await this.db.query("DELETE FROM moderators WHERE streamer_id = $1 AND platform = $2 AND login = $3", [
      streamerId,
      platform,
      normalizeLogin(login),
    ]);
    this.known.delete(streamerId);
    this.synced.delete(`${streamerId}:${platform}`);
  }

  async list(streamerId: string): Promise<Moderator[]> {
    return this.db.query<Moderator>(
      "SELECT platform, login, source FROM moderators WHERE streamer_id = $1 ORDER BY platform, login",
      [streamerId],
    );
  }

  /**
   * Channels this account may moderate, through any of its platform logins. Not its own.
   *
   * A mod the streamer typed in by name is tied to the first account that
   * logs in with that name. From then on only that account matches, so a
   * renamed mod keeps access and whoever takes the old name does not get it.
   */
  async channelsFor(accountId: string): Promise<ModChannel[]> {
    await this.db.query(
      `UPDATE moderators m SET platform_user_id = pa.platform_user_id
       FROM platform_accounts pa
       WHERE pa.streamer_id = $1 AND m.platform = pa.platform
         AND m.platform_user_id IS NULL AND m.login = lower(pa.login)`,
      [accountId],
    );
    return this.db.query<ModChannel>(
      `SELECT DISTINCT s.id AS "streamerId", s.display_name AS "displayName"
       FROM platform_accounts pa
       JOIN moderators m ON m.platform = pa.platform AND m.platform_user_id = pa.platform_user_id
       JOIN streamers s ON s.id = m.streamer_id
       WHERE pa.streamer_id = $1 AND s.streaming AND s.id <> $1
       ORDER BY s.display_name`,
      [accountId],
    );
  }

  /** Streamers always moderate their own queue. */
  async canModerate(accountId: string, streamerId: string): Promise<boolean> {
    if (accountId === streamerId) return true;
    return (await this.channelsFor(accountId)).some((channel) => channel.streamerId === streamerId);
  }

  /** A manual entry stays manual; anything else takes the newest source. */
  private async upsert(streamerId: string, platform: Platform, user: PlatformUser, source: ModeratorSource): Promise<void> {
    await this.db.query(
      `INSERT INTO moderators (streamer_id, platform, login, platform_user_id, source) VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (streamer_id, platform, login) DO UPDATE SET
         platform_user_id = EXCLUDED.platform_user_id,
         source = CASE WHEN moderators.source = 'manual' THEN 'manual' ELSE EXCLUDED.source END`,
      [streamerId, platform, user.login.toLowerCase(), user.id, source],
    );
  }

  private knownFor(streamerId: string): Promise<Set<string>> {
    let known = this.known.get(streamerId);
    if (!known) {
      // Manual entries are left out: chat never adds or removes them, so it needs no reminder of them.
      known = this.list(streamerId).then(
        (mods) => new Set(mods.filter((mod) => mod.source !== "manual").map((mod) => `${mod.platform}:${mod.login}`)),
      );
      this.known.set(streamerId, known);
    }
    return known;
  }
}

/** Streamers type names as they see them: "@SomeMod" or "SomeMod". */
function normalizeLogin(login: string): string {
  return login.trim().replace(/^@/, "").toLowerCase();
}
