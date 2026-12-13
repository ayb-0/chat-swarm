import { randomUUID } from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { summarize, type ServerFeatures, type StreamerLinks } from "@chatswarm/core";
import type { StreamerKeys } from "../accounts.js";
import { botNames } from "../chat/bots.js";
import { postgresPromptStore } from "../prompt-store.js";
import type { AppDependencies } from "./app.js";
import { sessionStreamerId } from "./session.js";

const settingsSchema = z.object({
  rules: z.object({
    keyword: z.string().regex(/^!\w{1,20}$/, "Keyword must look like !swarm"),
    maxLength: z.number().int().min(20).max(500),
    minimums: z.record(z.string().regex(/^[A-Z]{3,5}$/), z.number().min(0)),
  }),
  autoApprove: z.boolean(),
  chatBot: z.boolean(),
  queueLimit: z.number().int().min(1).max(50),
});

/**
 * The API behind the dashboard. Everything except /api/features needs a
 * logged-in session.
 */
export function registerDashboard(app: FastifyInstance, deps: AppDependencies): void {
  const { accounts, moderators, swarms, oauth, bots, db, publicUrl, devMode } = deps;

  /** Public: the landing page needs to know which logins exist. */
  app.get("/api/features", async (): Promise<ServerFeatures> => ({
    logins: { twitch: Boolean(oauth.twitch), youtube: Boolean(oauth.youtube), kick: Boolean(oauth.kick) },
    streamlabs: Boolean(oauth.streamlabs),
    streamelementsOAuth: Boolean(oauth.streamelements),
    bots: await botNames(bots),
    devMode,
  }));

  app.get("/api/me", async (request, reply) => {
    const streamerId = await requireSession(request, reply);
    if (!streamerId) return;
    const streamer = await accounts.get(streamerId);
    if (!streamer) return reply.code(401).send({ error: "Not logged in" });
    return { streamer, links: links(publicUrl, await accounts.keys(streamerId)) };
  });

  app.put("/api/settings", async (request, reply) => {
    const streamerId = await requireSession(request, reply);
    if (!streamerId) return;
    const parsed = settingsSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? "Invalid settings" });
    await accounts.updateSettings(streamerId, parsed.data);
    await swarms.reload(streamerId);
    return { ok: true };
  });

  /** Channels the logged-in person may moderate. Their own channel is on /dashboard instead. */
  app.get("/api/mod/channels", async (request, reply) => {
    const accountId = await requireSession(request, reply);
    if (!accountId) return;
    const account = await accounts.get(accountId);
    return { name: account?.displayName ?? "", channels: await moderators.channelsFor(accountId) };
  });

  app.get("/api/moderators", async (request, reply) => {
    const streamerId = await requireSession(request, reply);
    if (!streamerId) return;
    return { moderators: await moderators.list(streamerId) };
  });

  const moderatorBody = z.object({
    platform: z.enum(["twitch", "kick", "youtube"]),
    login: z.string().trim().min(1).max(60),
  });

  app.post("/api/moderators", async (request, reply) => {
    const streamerId = await requireSession(request, reply);
    if (!streamerId) return;
    const parsed = moderatorBody.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "Enter a platform and a username" });
    await moderators.add(streamerId, parsed.data.platform, parsed.data.login);
    return { moderators: await moderators.list(streamerId) };
  });

  app.delete("/api/moderators", async (request, reply) => {
    const streamerId = await requireSession(request, reply);
    if (!streamerId) return;
    const parsed = moderatorBody.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "Enter a platform and a username" });
    await moderators.remove(streamerId, parsed.data.platform, parsed.data.login);
    return { moderators: await moderators.list(streamerId) };
  });

  /** A moderator-only account starts using ChatSwarm on their own channel. */
  app.post("/api/start-streaming", async (request, reply) => {
    const streamerId = await requireSession(request, reply);
    if (!streamerId) return;
    await accounts.startStreaming(streamerId);
    await swarms.reload(streamerId);
    return { ok: true };
  });

  app.post("/api/keys/reset", async (request, reply) => {
    const streamerId = await requireSession(request, reply);
    if (!streamerId) return;
    return { links: links(publicUrl, await accounts.resetKeys(streamerId)) };
  });

  /**
   * Fallback for StreamElements while the OAuth app is not approved: the
   * streamer pastes their overlay token (read-only, preferred) or their JWT.
   */
  app.put("/api/tools/streamelements", async (request, reply) => {
    const streamerId = await requireSession(request, reply);
    if (!streamerId) return;
    const parsed = z.object({ token: z.string().trim().min(20) }).safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "That does not look like a StreamElements token" });
    await accounts.setDonationTool(streamerId, "streamelements", { kind: "streamelements-token", token: parsed.data.token });
    await swarms.reload(streamerId);
    return { ok: true };
  });

  app.delete<{ Params: { tool: string } }>("/api/tools/:tool", async (request, reply) => {
    const streamerId = await requireSession(request, reply);
    if (!streamerId) return;
    const tool = z.enum(["streamlabs", "streamelements"]).parse(request.params.tool);
    await accounts.removeDonationTool(streamerId, tool);
    await swarms.reload(streamerId);
    return { ok: true };
  });

  app.delete<{ Params: { platform: string } }>("/api/platforms/:platform", async (request, reply) => {
    const streamerId = await requireSession(request, reply);
    if (!streamerId) return;
    const platform = z.enum(["twitch", "youtube", "kick"]).parse(request.params.platform);
    await accounts.disconnectPlatform(streamerId, platform);
    await swarms.reload(streamerId);
    return { ok: true };
  });

  /** Sends a prompt through the whole chain, to check the setup before going live. Free and unlimited. */
  app.post("/api/test-prompt", async (request, reply) => {
    const streamerId = await requireSession(request, reply);
    if (!streamerId) return;
    const { text } = z.object({ text: z.string().min(1).max(300) }).parse(request.body);
    const swarm = await swarms.get(streamerId);
    const { keyword } = (await accounts.get(streamerId))!.settings.rules;
    return swarm.queue.receive({
      id: randomUUID(),
      source: "test",
      viewer: "ChatSwarm test",
      money: { amount: 0, currency: "TEST" },
      message: `${keyword} ${text}`,
      receivedAt: new Date(),
    });
  });

  /** How each connection is doing right now. The dashboard polls this. */
  app.get("/api/status", async (request, reply) => {
    const streamerId = await requireSession(request, reply);
    if (!streamerId) return;
    return { connections: (await swarms.get(streamerId)).status() };
  });

  /** Last 30 days. */
  app.get("/api/stats", async (request, reply) => {
    const streamerId = await requireSession(request, reply);
    if (!streamerId) return;
    const prompts = await postgresPromptStore(db, streamerId).since(new Date(Date.now() - 30 * 86_400_000));
    return summarize(prompts);
  });
}

async function requireSession(request: FastifyRequest, reply: FastifyReply): Promise<string | undefined> {
  const streamerId = sessionStreamerId(request);
  if (!streamerId) await reply.code(401).send({ error: "Not logged in" });
  return streamerId;
}

function links(publicUrl: string, keys: StreamerKeys): StreamerLinks {
  return {
    dock: `${publicUrl}/moderate?key=${keys.moderator}`,
    overlay: `${publicUrl}/overlay?key=${keys.overlay}`,
    mcp: `${publicUrl}/mcp?key=${keys.agent}`,
  };
}
