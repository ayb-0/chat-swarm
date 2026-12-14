import { join } from "node:path";
import { Accounts } from "./accounts.js";
import type { Platform } from "@chatswarm/core";
import { botNames, type Bots } from "./chat/bots.js";
import { KickBot } from "./chat/kick-bot.js";
import { TwitchBot } from "./chat/twitch-bot.js";
import { YouTubeBot } from "./chat/youtube-bot.js";
import { loadConfig } from "./config.js";
import { KickWebhooks } from "./connectors/kick.js";
import { openDatabase } from "./db.js";
import { createApp, createLogger } from "./http/app.js";
import { oauthProvider, type OAuthName, type OAuthProvider } from "./oauth.js";
import { createSafetyCheck } from "./safety.js";
import { Secrets } from "./secrets.js";
import { Swarms } from "./swarms.js";
import { Moderators } from "./moderators.js";
import { keepDataTidy } from "./retention.js";

const config = loadConfig();
const db = await openDatabase(config.databaseUrl, join(config.localDataDir, "db"));

const oauth: Partial<Record<OAuthName, OAuthProvider>> = {};
for (const [name, client] of Object.entries(config.oauth)) {
  oauth[name as OAuthName] = oauthProvider(name as OAuthName, client);
}
// The ChatSwarm bots log in through the same apps as streamers.
if (config.oauth.twitch) oauth.twitch_bot = oauthProvider("twitch_bot", config.oauth.twitch);
if (config.oauth.youtube) oauth.youtube_bot = oauthProvider("youtube_bot", config.oauth.youtube);
if (config.oauth.kick) oauth.kick_bot = oauthProvider("kick_bot", config.oauth.kick);

const accounts = new Accounts(db, new Secrets(config.encryptionKey), oauth);
const moderators = new Moderators(db);
const log = createLogger();
// A forgotten rejection somewhere (a failed token save, say) must not stop
// every streamer's swarm mid-stream. Node would exit on it by default.
process.on("unhandledRejection", (error) => log.error({ error }, "Unhandled rejection"));
const kickWebhooks = new KickWebhooks(log);

const bots: Bots = {
  twitch: config.oauth.twitch && new TwitchBot(accounts, config.oauth.twitch, log),
  youtube: config.oauth.youtube && new YouTubeBot(accounts),
  kick: config.oauth.kick && new KickBot(accounts, kickWebhooks),
};
await bots.twitch?.reload();

const swarms = new Swarms({
  db,
  accounts,
  moderators,
  safety: createSafetyCheck({ anthropicApiKey: config.anthropicApiKey }),
  kickWebhooks,
  twitchClient: config.oauth.twitch,
  bots,
  publicUrl: config.publicUrl,
  log,
});
await swarms.startAll();
keepDataTidy(db, log);

const app = await createApp({
  db,
  accounts,
  moderators,
  swarms,
  oauth,
  kickWebhooks,
  bots,
  publicUrl: config.publicUrl,
  sessionSecret: config.sessionSecret,
  adminKey: config.adminKey,
  devMode: config.devMode,
  aiSafety: Boolean(config.anthropicApiKey),
  contactEmail: config.contactEmail,
  log,
});

await app.listen({ port: config.port, host: "0.0.0.0" });
app.log.info(`ChatSwarm is running at ${config.publicUrl}`);
if (config.devMode) app.log.info(`Dev mode: log in as a test streamer at ${config.publicUrl}/auth/dev`);
for (const [platform, name] of Object.entries(await botNames(bots))) {
  if (bots[platform as Platform] && !name) {
    app.log.info(
      // Never log the admin key itself: logs are shared and kept longer than secrets should be.
      `No ChatSwarm bot on ${platform} yet. Connect it at ${config.publicUrl}/auth/${platform}_bot?key=<ADMIN_KEY>`,
    );
  }
}

/**
 * Render sends SIGTERM on every deploy and waits 30 seconds. Every queue change
 * is saved first; open AI long-polls get a few seconds, then the process exits
 * and the AI reconnects to the new server by itself.
 */
const SHUTDOWN_GRACE_MS = 5000;
const shutdown = async () => {
  bots.twitch?.stop();
  await swarms.stopAll();
  await Promise.race([app.close(), new Promise((resolve) => setTimeout(resolve, SHUTDOWN_GRACE_MS))]);
  await db.close();
  process.exit(0);
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
