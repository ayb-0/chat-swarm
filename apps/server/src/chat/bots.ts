import type { Platform } from "@chatswarm/core";
import type { KickBot } from "./kick-bot.js";
import type { TwitchBot } from "./twitch-bot.js";
import type { YouTubeBot } from "./youtube-bot.js";

/** The ChatSwarm bots, one per platform this server has an app for. */
export interface Bots {
  twitch?: TwitchBot | undefined;
  youtube?: YouTubeBot | undefined;
  kick?: KickBot | undefined;
}

/** Names of the connected bot accounts, for the dashboard. */
export async function botNames(bots: Bots): Promise<Record<Platform, string | null>> {
  const [twitch, youtube, kick] = await Promise.all([bots.twitch?.name(), bots.youtube?.name(), bots.kick?.name()]);
  return { twitch: twitch ?? null, youtube: youtube ?? null, kick: kick ?? null };
}
