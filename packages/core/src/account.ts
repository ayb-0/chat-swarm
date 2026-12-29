import { DEFAULT_RULES, type SwarmRules } from "./donation.js";

/**
 * A streamer as the dashboard sees it. Shared by the server (which builds it)
 * and the web app (which shows it), so both always agree on the shape.
 */
export interface Streamer {
  id: string;
  displayName: string;
  settings: StreamerSettings;
  /** False for accounts that only moderate others; they get a swarm once they start using ChatSwarm themselves. */
  streaming: boolean;
  platforms: PlatformAccount[];
  donationTools: DonationTool[];
}

export type Platform = "twitch" | "youtube" | "kick";
export type DonationTool = "streamlabs" | "streamelements";

export interface PlatformAccount {
  platform: Platform;
  platformUserId: string;
  login: string;
  displayName: string;
}

export interface StreamerSettings {
  /** What the streamer is building, in their own words, so ideas can fit it. Empty if they did not say. */
  game: string;
  rules: SwarmRules;
  /** Approve prompts that pass the safety check without a moderator. */
  autoApprove: boolean;
  /** Post prompt updates in chat and accept moderator commands there. */
  chatBot: boolean;
  /** Most approved ideas that may wait for the AI at once. Keeps hype streams from building a backlog nobody sees built. */
  queueLimit: number;
}

export const DEFAULT_SETTINGS: StreamerSettings = {
  game: "",
  rules: DEFAULT_RULES,
  autoApprove: false,
  chatBot: true,
  queueLimit: 5,
};

/** The streamer's secret links. */
export interface StreamerLinks {
  /** Moderator queue and OBS dock. Shareable with mods. */
  dock: string;
  /** OBS overlay. Read-only. */
  overlay: string;
  /** MCP endpoint for the streamer's AI. */
  mcp: string;
}

/** What this server offers, so the web app only shows what works. */
export interface ServerFeatures {
  logins: Record<Platform, boolean>;
  streamlabs: boolean;
  /** OAuth for StreamElements. Without it, streamers paste their JWT. */
  streamelementsOAuth: boolean;
  /** Names of the ChatSwarm bot accounts per platform, if the server owner connected them. */
  bots: Record<Platform, string | null>;
  /** The server checks ideas with AI. Without it, auto-approve is off and only the built-in rules run. */
  aiSafety: boolean;
  devMode: boolean;
}

/**
 * Where ChatSwarm learned someone moderates a channel:
 *   platform  the platform's moderator list (Twitch)
 *   chat      seen with a moderator badge in the streamer's chat
 *   manual    added by the streamer in the dashboard
 */
export type ModeratorSource = "platform" | "chat" | "manual";

export interface Moderator {
  platform: Platform;
  /** Lowercase username. */
  login: string;
  source: ModeratorSource;
}

/** A channel someone may moderate. */
export interface ModChannel {
  streamerId: string;
  displayName: string;
}

/**
 * How one of a streamer's connections is doing, for the dashboard.
 *   ok          working
 *   connecting  starting up or reconnecting
 *   error       not working; `detail` says what to do
 *   off         turned off or not set up
 */
export type ConnectionState = "ok" | "connecting" | "error" | "off";

export interface ConnectionStatus {
  /** Stable id, e.g. "streamelements", "twitch-bot", "ai". */
  id: string;
  label: string;
  state: ConnectionState;
  detail?: string;
}
