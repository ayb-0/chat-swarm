import Fastify, { type FastifyBaseLogger, type FastifyError, type FastifyInstance } from "fastify";
import cookie from "@fastify/cookie";
import websocket from "@fastify/websocket";
import { pino } from "pino";
import type { Accounts } from "../accounts.js";
import type { Bots } from "../chat/bots.js";
import type { KickWebhooks } from "../connectors/kick.js";
import type { Database } from "../db.js";
import type { OAuthName, OAuthProvider } from "../oauth.js";
import type { Swarms } from "../swarms.js";
import { registerMcp } from "../mcp.js";
import { registerAdmin } from "./admin.js";
import { registerAuth } from "./auth.js";
import { registerChannel } from "./channel.js";
import { registerDashboard } from "./dashboard.js";
import { registerLive } from "./live.js";
import { registerPages } from "./pages.js";
import { Sessions } from "./session.js";
import { registerWebhooks } from "./webhooks.js";
import type { Moderators } from "../moderators.js";

export interface AppDependencies {
  db: Database;
  accounts: Accounts;
  moderators: Moderators;
  swarms: Swarms;
  oauth: Partial<Record<OAuthName, OAuthProvider>>;
  kickWebhooks: KickWebhooks;
  bots: Bots;
  publicUrl: string;
  sessionSecret: string;
  /** The account that may open /admin and connect the bots. */
  adminAccountId: string | undefined;
  devMode: boolean;
  /** Ideas are checked with AI as well as the built-in rules. */
  aiSafety: boolean;
  contactEmail: string | undefined;
  log: FastifyBaseLogger;
}

/** Shared by the app and the swarms. Keys travel in query strings; keep them out of the logs. */
export function createLogger(): FastifyBaseLogger {
  return pino({
    level: process.env.LOG_LEVEL ?? "info",
    serializers: {
      req: (request: { method: string; url: string }) => ({
        method: request.method,
        url: request.url.replace(/key=[^&]+/, "key=***"),
      }),
    },
  });
}

/**
 * The HTTP surface of ChatSwarm:
 *   pages      the web app (landing, dashboard, queue), the OBS overlay, privacy and terms
 *   auth       logging in with Twitch, YouTube or Kick, and connecting donation tools
 *   dashboard  the streamer's setup page and its API (session cookie)
 *   live       the queue, OBS dock and overlay with live updates (login or per-streamer keys)
 *   webhooks   Kick (signature-checked)
 *   channel    a streamer's public page of ideas
 *   admin      the operator's overview (the owner's session)
 * plus the MCP endpoint for the streamer's AI.
 */
export async function createApp(deps: AppDependencies): Promise<FastifyInstance> {
  const app = Fastify({ loggerInstance: deps.log, trustProxy: true });
  await app.register(cookie, { secret: deps.sessionSecret });
  await app.register(websocket);
  app.setErrorHandler((error: FastifyError, request, reply) => {
    const status = error.statusCode ?? 500;
    if (status < 500) return reply.code(status).send({ error: error.message });
    // The details can name tables, queries or services, so they only go to the log.
    request.log.error({ err: error }, "Request failed");
    return reply.code(500).send({ error: "Something went wrong. Try again." });
  });
  app.addHook("onSend", async (request, reply) => {
    // Some addresses hold a key. Without this the browser repeats them in the Referer header, which proxies log.
    reply.header("referrer-policy", "strict-origin");
    // Nobody may put our buttons inside their page. The overlay has none, and stream tools may embed it.
    if (request.routeOptions.url !== "/overlay") reply.header("content-security-policy", "frame-ancestors 'none'");
  });

  const sessions = new Sessions(deps.db, {
    secure: deps.publicUrl.startsWith("https://"),
    adminAccountId: deps.adminAccountId,
  });
  registerPages(app, { ...deps, sessions });
  registerAuth(app, { ...deps, sessions });
  registerDashboard(app, { ...deps, sessions });
  registerLive(app, { ...deps, sessions });
  registerWebhooks(app, deps);
  registerChannel(app, deps);
  registerAdmin(app, { ...deps, sessions });
  registerMcp(app, deps);
  return app;
}
