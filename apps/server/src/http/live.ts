import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import type { Actor } from "@chatswarm/core";
import type { KeyKind } from "../accounts.js";
import type { Swarm } from "../swarms.js";
import type { AppDependencies } from "./app.js";

/**
 * The API used during a stream by the queue page (also the OBS dock) and the
 * OBS overlay. Opened with a per-streamer key instead of a login.
 *
 *   moderator key  page, live updates, approve/skip/undo/pause/panic
 *   overlay key    overlay and live updates only
 */
export function registerLive(app: FastifyInstance, { accounts, swarms }: AppDependencies): void {
  const swarmFor = async (request: FastifyRequest, allowed: KeyKind[]): Promise<Swarm | undefined> => {
    const key = (request.query as { key?: string }).key;
    const found = key ? await accounts.findByKey(key) : undefined;
    return found && allowed.includes(found.kind) ? swarms.get(found.streamerId) : undefined;
  };

  app.get("/live", { websocket: true }, async (socket, request) => {
    const swarm = await swarmFor(request, ["moderator", "overlay"]);
    if (!swarm) return socket.close(4401, "Missing or wrong key");

    const { queue } = swarm;
    socket.send(JSON.stringify({ type: "snapshot", prompts: queue.list(), paused: queue.isPaused() }));
    const unsubscribe = queue.onChange((change) => socket.send(JSON.stringify(change)));
    socket.on("close", unsubscribe);
  });

  const body = z.object({ moderator: z.string().min(1).max(50).default("moderator") });
  const actor = (request: FastifyRequest): Actor => ({ kind: "moderator", name: body.parse(request.body ?? {}).moderator });

  app.post<{ Params: { id: string; action: string } }>("/api/queue/:id/:action", async (request, reply) => {
    const swarm = await swarmFor(request, ["moderator"]);
    if (!swarm) return reply.code(401).send({ error: "Missing or wrong key" });
    const { queue } = swarm;
    const id = request.params.id;
    if (request.params.action === "approve") {
      const result = queue.approve(id, actor(request));
      if (result === "queue_full")
        return reply.code(409).send({ error: `The queue is full: ${queue.waiting()} ideas are waiting for the AI.` });
      return queue.get(id) ?? reply.code(404).send({ error: "Unknown prompt" });
    }
    const actions = {
      skip: () => queue.skip(id, actor(request)),
      undo: () => queue.undo(id, actor(request)),
    };
    const action = actions[request.params.action as keyof typeof actions];
    const prompt = action?.();
    return prompt ?? reply.code(404).send({ error: "Unknown prompt or action" });
  });

  app.post<{ Params: { action: string } }>("/api/queue/:action", async (request, reply) => {
    const swarm = await swarmFor(request, ["moderator"]);
    if (!swarm) return reply.code(401).send({ error: "Missing or wrong key" });
    const { queue } = swarm;
    switch (request.params.action) {
      case "pause":
        queue.setPaused(true);
        break;
      case "resume":
        queue.setPaused(false);
        break;
      case "panic":
        queue.panic(actor(request));
        break;
      default:
        return reply.code(404).send({ error: "Unknown action" });
    }
    return { paused: queue.isPaused() };
  });
}
