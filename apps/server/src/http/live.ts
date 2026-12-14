import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { overlayIdea, type Actor, type Prompt } from "@chatswarm/core";
import type { KeyKind } from "../accounts.js";
import type { Swarm } from "../swarms.js";
import type { AppDependencies } from "./app.js";
import type { Sessions } from "./session.js";

/** Whose queue a request may use, and who is acting. */
interface Access {
  swarm: Swarm;
  /** Logged-in moderators act under their own name; key holders type one in. */
  name: string | undefined;
  /** The overlay key: read-only, and only sees approved ideas. */
  overlay: boolean;
}

/**
 * The API used during a stream by the queue page (also the OBS dock) and the
 * OBS overlay. Two ways in:
 *
 *   ?channel=<id> + login   moderators and the streamer, checked against the
 *                           channel's moderators; page, live updates, actions
 *   ?key=<moderator key>    the streamer's own OBS dock; same as above
 *   ?key=<overlay key>      overlay and live updates only
 */
export function registerLive(
  app: FastifyInstance,
  { accounts, moderators, swarms, sessions }: AppDependencies & { sessions: Sessions },
): void {
  const accessFor = async (request: FastifyRequest, allowed: KeyKind[]): Promise<Access | undefined> => {
    const { key, channel } = request.query as { key?: string; channel?: string };
    if (key) {
      const found = await accounts.findByKey(key);
      if (!found || !allowed.includes(found.kind)) return undefined;
      return { swarm: await swarms.get(found.streamerId), name: undefined, overlay: found.kind === "overlay" };
    }

    const accountId = await sessions.accountId(request);
    if (!channel || !accountId || !allowed.includes("moderator")) return undefined;
    if (!(await moderators.canModerate(accountId, channel))) return undefined;
    const account = await accounts.get(accountId);
    return account && { swarm: await swarms.get(channel), name: account.displayName, overlay: false };
  };

  app.get("/live", { websocket: true }, async (socket, request) => {
    const access = await accessFor(request, ["moderator", "overlay"]);
    if (!access) return socket.close(4401, "No access to this queue");

    const { queue } = access.swarm;
    // Moderators see everything; the overlay only what was let through.
    const view = access.overlay ? overlayIdea : (prompt: Prompt) => prompt;
    socket.send(JSON.stringify({ type: "snapshot", prompts: queue.list().flatMap((p) => view(p) ?? []), paused: queue.isPaused() }));
    const unsubscribe = queue.onChange((change) => {
      if (change.type === "paused") return socket.send(JSON.stringify(change));
      const prompt = view(change.prompt);
      if (prompt) socket.send(JSON.stringify({ type: "prompt", prompt }));
    });
    socket.on("close", unsubscribe);
  });

  const body = z.object({ moderator: z.string().min(1).max(50).default("moderator") });
  const actorFor = (request: FastifyRequest, access: Access): Actor => ({
    kind: "moderator",
    name: access.name ?? body.parse(request.body ?? {}).moderator,
  });

  app.post<{ Params: { id: string; action: string } }>("/api/queue/:id/:action", async (request, reply) => {
    const access = await accessFor(request, ["moderator"]);
    if (!access) return reply.code(403).send({ error: "You can't moderate this queue" });
    const { queue } = access.swarm;
    const actor = actorFor(request, access);
    const id = request.params.id;
    if (request.params.action === "approve") {
      const result = queue.approve(id, actor);
      if (result === "queue_full")
        return reply.code(409).send({ error: `The queue is full: ${queue.waiting()} ideas are waiting for the AI.` });
      return queue.get(id) ?? reply.code(404).send({ error: "Unknown prompt" });
    }
    if (request.params.action === "block") {
      const prompt = queue.get(id);
      if (!prompt) return reply.code(404).send({ error: "Unknown prompt" });
      await queue.blockViewer(prompt.donation.viewer, actor);
      return queue.get(id);
    }
    const actions = {
      skip: () => queue.skip(id, actor),
      undo: () => queue.undo(id, actor),
      fail: () => queue.markFailed(id, actor),
    };
    const action = actions[request.params.action as keyof typeof actions];
    const prompt = action?.();
    return prompt ?? reply.code(404).send({ error: "Unknown prompt or action" });
  });

  app.post<{ Params: { action: string } }>("/api/queue/:action", async (request, reply) => {
    const access = await accessFor(request, ["moderator"]);
    if (!access) return reply.code(403).send({ error: "You can't moderate this queue" });
    const { queue } = access.swarm;
    const actor = actorFor(request, access);
    switch (request.params.action) {
      case "pause":
        queue.setPaused(true);
        break;
      case "resume":
        queue.setPaused(false);
        break;
      case "panic":
        queue.panic(actor);
        break;
      default:
        return reply.code(404).send({ error: "Unknown action" });
    }
    return { paused: queue.isPaused() };
  });
}
