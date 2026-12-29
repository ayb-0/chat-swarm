import { readFile } from "node:fs/promises";
import { publicIdea, type Platform, type PublicChannel } from "@chatswarm/core";
import type { FastifyInstance } from "fastify";
import { WEB_BUILD } from "../paths.js";
import type { AppDependencies } from "./app.js";
import { withLinkPreview } from "./link-preview.js";

const PLATFORMS: Platform[] = ["twitch", "kick", "youtube"];
const SHOWN = 50;
/** Every open page asks again every 10 seconds. With thousands of viewers, this keeps the database out of it. */
const FRESH_MS = 3000;
/** Bounds memory when someone asks for endless made-up names. */
const MAX_CACHED = 1000;

/**
 * A streamer's public ChatSwarm page, e.g. chatswarm.app/twitch/xqc: what the
 * swarm is building, what is next and what got built. Viewers land here from
 * the bot's !swarm reply. Pending and skipped ideas never show.
 */
export function registerChannel(
  app: FastifyInstance,
  { accounts, swarms, publicUrl }: Pick<AppDependencies, "accounts" | "swarms" | "publicUrl">,
): void {
  const find = async (platform: string, login: string) =>
    PLATFORMS.includes(platform as Platform) ? accounts.findChannel(platform as Platform, login) : undefined;

  const load = async (platform: string, login: string): Promise<PublicChannel | undefined> => {
    const channel = await find(platform, login);
    if (!channel) return undefined;
    const { queue } = await swarms.get(channel.streamerId);
    const game = (await accounts.get(channel.streamerId))?.settings.game ?? "";
    const ideas = queue.list().flatMap((prompt) => publicIdea(prompt) ?? []);
    return { displayName: channel.displayName, game, paused: queue.isPaused(), ideas: ideas.slice(0, SHOWN) };
  };

  /** Shares one answer, also while it is still loading, between everyone who asks within FRESH_MS. */
  const cache = new Map<string, { at: number; body: Promise<PublicChannel | undefined> }>();
  const cached = (platform: string, login: string) => {
    const key = `${platform}/${login.toLowerCase()}`;
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < FRESH_MS) return hit.body;
    if (cache.size >= MAX_CACHED) cache.clear();
    const body = load(platform, login);
    cache.set(key, { at: Date.now(), body });
    body.catch(() => cache.delete(key));
    return body;
  };

  app.get("/api/channel/:platform/:login", async (request, reply) => {
    const { platform, login } = request.params as { platform: string; login: string };
    return (await cached(platform, login)) ?? reply.code(404).send({ error: "No ChatSwarm here" });
  });

  for (const platform of PLATFORMS) {
    app.get(`/${platform}/:login`, async (request, reply) => {
      const { login } = request.params as { login: string };
      const channel = await find(platform, login);
      // The page itself explains that this streamer does not use ChatSwarm.
      if (!channel) return reply.code(404).sendFile("channel.html", WEB_BUILD);

      const page = withLinkPreview(await readFile(`${WEB_BUILD}channel.html`, "utf8"), {
        title: `${channel.displayName}'s swarm`,
        description: `Tip with !swarm and your idea. If the mods approve it, ${channel.displayName}'s AI builds it live on stream.`,
        url: `${publicUrl}/${platform}/${login.toLowerCase()}`,
        image: `${publicUrl}/og.png`,
      });
      return reply.type("text/html").send(page);
    });
  }
}
