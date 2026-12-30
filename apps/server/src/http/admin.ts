import type { FastifyInstance } from "fastify";
import type { AppDependencies } from "./app.js";
import { escapeHtml } from "./link-preview.js";
import type { Sessions } from "./session.js";

interface StreamerRow {
  id: string;
  display_name: string;
  platforms: string | null;
  created_at: Date;
  prompts_week: number;
}

/**
 * The operator's overview at /admin: who streams with ChatSwarm, how busy
 * they are, and which connections are broken. Only for the server owner's
 * account. Anyone else sees their own account ID, which is how an owner finds
 * the value for ADMIN_ACCOUNT_ID.
 */
export function registerAdmin(
  app: FastifyInstance,
  { db, swarms, sessions }: Pick<AppDependencies, "db" | "swarms"> & { sessions: Sessions },
): void {
  app.get("/admin", async (request, reply) => {
    if (!(await sessions.isAdmin(request))) {
      const accountId = await sessions.accountId(request);
      return accountId
        ? reply.code(403).send(`Only for the server owner. Your account ID is ${accountId}`)
        : reply.code(401).send("Log in on the homepage first.");
    }

    const streamers = await db.query<StreamerRow>(
      `SELECT s.id, s.display_name, s.created_at,
         (SELECT string_agg(p.platform || '/' || p.login, ', ') FROM platform_accounts p WHERE p.streamer_id = s.id) AS platforms,
         (SELECT count(*)::int FROM prompts pr WHERE pr.streamer_id = s.id AND pr.created_at > now() - interval '7 days') AS prompts_week
       FROM streamers s WHERE s.streaming ORDER BY prompts_week DESC, s.created_at DESC`,
    );
    const [totals] = await db.query<{ moderators: number; prompts_day: number }>(
      `SELECT (SELECT count(*)::int FROM streamers WHERE NOT streaming) AS moderators,
              (SELECT count(*)::int FROM prompts WHERE created_at > now() - interval '1 day') AS prompts_day`,
    );
    const problems = new Map(
      swarms.all().map((swarm) => [
        swarm.streamerId,
        swarm
          .status()
          .filter((c) => c.state === "error" || (c.id === "ai" && c.state === "ok"))
          .map((c) => (c.state === "ok" ? "AI connected" : `${c.label}: ${c.detail ?? "error"}`)),
      ]),
    );

    const rows = streamers
      .map(
        (s) => `<tr><td>${escapeHtml(s.display_name)}</td><td>${escapeHtml(s.platforms ?? "")}</td><td>${s.prompts_week}</td>
<td>${s.created_at.toISOString().slice(0, 10)}</td><td>${(problems.get(s.id) ?? []).map(escapeHtml).join("<br>")}</td></tr>`,
      )
      .join("\n");

    return reply.type("text/html").send(`<!doctype html><meta charset="utf-8"><title>ChatSwarm admin</title>
<meta name="robots" content="noindex">
<style>body{font:14px/1.5 system-ui,sans-serif;margin:32px}table{border-collapse:collapse}td,th{padding:6px 12px;border-bottom:1px solid #8884;text-align:left;vertical-align:top}
:root{color-scheme:dark}body{background:#0f0f11;color:#ececee}</style>
<h1>ChatSwarm admin</h1>
<p>${streamers.length} streamers · ${totals?.moderators ?? 0} moderator-only accounts · ${totals?.prompts_day ?? 0} prompts in the last 24 hours</p>
<table><tr><th>Streamer</th><th>Platforms</th><th>Prompts (7 days)</th><th>Joined</th><th>Now</th></tr>
${rows}</table>`);
  });
}
