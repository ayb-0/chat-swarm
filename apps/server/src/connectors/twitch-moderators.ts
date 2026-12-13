import { ApiClient } from "@twurple/api";
import type { AuthProvider } from "@twurple/auth";
import type { FastifyBaseLogger } from "fastify";
import type { PlatformUser } from "../moderators.js";
import type { Connector, StatusReport } from "./connector.js";

const REFRESH_MS = 10 * 60_000;

/**
 * Keeps ChatSwarm's moderator list in step with the channel's Twitch mods,
 * now and every ten minutes. Brings in no donations; it only runs alongside
 * the swarm. Needs the broadcaster's token with the moderation:read scope;
 * streamers who logged in before that scope existed get a hint in the log
 * and still have mods seen in chat.
 */
export function twitchModeratorSync(
  authProvider: AuthProvider,
  broadcasterId: string,
  onModerators: (users: PlatformUser[]) => Promise<void>,
  log: FastifyBaseLogger,
): Connector {
  const api = new ApiClient({ authProvider });
  let timer: NodeJS.Timeout | undefined;
  let report: StatusReport = () => {};

  const sync = async () => {
    try {
      const mods = await api.moderation.getModeratorsPaginated(broadcasterId).getAll();
      await onModerators(mods.map((mod) => ({ id: mod.userId, login: mod.userName })));
      report("ok");
    } catch (error) {
      log.warn({ error }, "Could not read Twitch moderators; logging in with Twitch again grants access");
      report("error", "Log in with Twitch again so ChatSwarm can read your mod list.");
    }
  };

  return {
    name: "twitch-moderators",
    label: "Twitch mod list",

    async start(_onDonation, status) {
      report = status;
      await sync();
      timer = setInterval(() => void sync(), REFRESH_MS);
    },

    async stop() {
      clearInterval(timer);
    },
  };
}
