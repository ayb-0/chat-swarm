import { timingSafeEqual } from "node:crypto";
import type { FastifyInstance } from "fastify";
import type { Platform } from "@chatswarm/core";
import { streamlabsSocketToken, type BotLogin, type OAuthName, type TokenSet } from "../oauth.js";
import type { AppDependencies } from "./app.js";
import { endSession, sessionStreamerId, startSession } from "./session.js";

const FLOW_COOKIE = "chatswarm_oauth";
const PLATFORMS: OAuthName[] = ["twitch", "youtube", "kick"];

/**
 * OAuth logins and connections.
 *
 *   /auth/twitch, /auth/youtube, /auth/kick   log in, or add a platform when logged in
 *   /auth/streamlabs, /auth/streamelements    connect a donation tool (logged in)
 *   /auth/<platform>_bot?key=<admin key>      the server owner connects a ChatSwarm bot account
 *
 * The OAuth state and PKCE verifier travel in a short-lived signed cookie.
 */
export function registerAuth(app: FastifyInstance, deps: AppDependencies): void {
  const { accounts, swarms, oauth, bots, publicUrl, adminKey, devMode } = deps;
  const secure = publicUrl.startsWith("https://");
  const redirectUri = (name: OAuthName) => `${publicUrl}/auth/${name}/callback`;

  /** `?as=mod` is a moderator logging in: they land on /mod, and a new account does not start a swarm. */
  app.get<{ Params: { name: OAuthName }; Querystring: { key?: string; as?: string } }>("/auth/:name", async (request, reply) => {
    const provider = oauth[request.params.name];
    if (!provider) return reply.code(404).send("This login is not set up on this server.");
    // Bot accounts speak for ChatSwarm in every channel, so only the server owner may connect them.
    if (isBotLogin(provider.name)) {
      if (!matches(request.query.key ?? "", adminKey)) return reply.code(401).send("Wrong admin key.");
    } else if (!PLATFORMS.includes(provider.name) && !sessionStreamerId(request)) {
      return reply.redirect("/");
    }

    const { url, state, verifier } = provider.start(redirectUri(provider.name));
    const flow: Flow = { name: provider.name, state, verifier, asModerator: request.query.as === "mod" };
    reply.setCookie(FLOW_COOKIE, JSON.stringify(flow), {
      path: "/auth",
      httpOnly: true,
      sameSite: "lax",
      secure,
      signed: true,
      maxAge: 600,
    });
    return reply.redirect(url);
  });

  app.get<{ Params: { name: OAuthName }; Querystring: { code?: string; state?: string } }>(
    "/auth/:name/callback",
    async (request, reply) => {
      const flow = readFlow(request.cookies[FLOW_COOKIE], request.unsignCookie.bind(request));
      reply.clearCookie(FLOW_COOKIE, { path: "/auth" });
      const provider = oauth[request.params.name];
      const { code, state } = request.query;
      // The flow cookie can only have been set by /auth/:name, which checked the admin key for the bot.
      if (!provider || !flow || flow.name !== provider.name || !code || state !== flow.state) {
        return reply.redirect("/?error=login");
      }

      const tokens = await provider.exchange(code, flow.verifier, redirectUri(provider.name));
      const current = sessionStreamerId(request);

      if (isBotLogin(provider.name)) {
        const platform = provider.name.replace(/_bot$/, "") as Platform;
        await accounts.setBot(platform, await provider.profile(tokens), tokens);
        if (platform === "twitch") await bots.twitch?.reload();
        await swarms.reloadAll();
        return reply.type("text/html").send(`The ChatSwarm bot for ${platform} is connected. You can close this tab.`);
      }

      switch (provider.name) {
        case "streamlabs":
        case "streamelements":
          if (!current) return reply.redirect("/");
          await accounts.setDonationTool(current, provider.name, await toolCredentials(provider.name, tokens));
          await swarms.reload(current);
          return reply.redirect("/dashboard");

        default: {
          const profile = await provider.profile(tokens);
          const { asModerator } = flow;
          const streamerId = await accounts.login(provider.name as Platform, profile, tokens, current, { asModerator });
          startSession(reply, streamerId, secure);
          await swarms.reload(streamerId);
          return reply.redirect(asModerator ? "/mod" : "/dashboard");
        }
      }
    },
  );

  app.post("/auth/logout", async (_request, reply) => {
    endSession(reply);
    return { ok: true };
  });

  if (devMode) {
    // Lets you try the dashboard without setting up any OAuth app.
    app.get("/auth/dev", async (request, reply) => {
      const streamerId = sessionStreamerId(request) ?? (await accounts.create("Test streamer"));
      startSession(reply, streamerId, secure);
      return reply.redirect("/dashboard");
    });
  }
}

async function toolCredentials(name: "streamlabs" | "streamelements", tokens: TokenSet) {
  return name === "streamlabs"
    ? ({ kind: "streamlabs-socket", token: await streamlabsSocketToken(tokens.accessToken) } as const)
    : ({ kind: "streamelements-oauth", tokens } as const);
}

interface Flow {
  name: OAuthName;
  state: string;
  verifier: string;
  asModerator: boolean;
}

function readFlow(
  raw: string | undefined,
  unsign: (value: string) => { valid: boolean; value: string | null },
): Flow | undefined {
  if (!raw) return undefined;
  const { valid, value } = unsign(raw);
  if (!valid || !value) return undefined;
  try {
    return JSON.parse(value) as Flow;
  } catch {
    return undefined;
  }
}

function isBotLogin(name: OAuthName): name is BotLogin {
  return name.endsWith("_bot");
}

function matches(given: string, expected: string): boolean {
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}
