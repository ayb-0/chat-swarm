import type { FastifyInstance } from "fastify";
import type { AppDependencies } from "./app.js";

/**
 * Platforms that push events to ChatSwarm. Bodies stay raw strings because
 * Kick signs the exact bytes it sends.
 */
export function registerWebhooks(app: FastifyInstance, { kickWebhooks }: AppDependencies): void {
  void app.register(async (scope) => {
    scope.addContentTypeParser("application/json", { parseAs: "string" }, (_request, raw, done) => done(null, raw));

    scope.post("/webhooks/kick", async (request, reply) => {
      return reply.code(await kickWebhooks.handle(request.headers, String(request.body ?? ""))).send();
    });
  });
}
