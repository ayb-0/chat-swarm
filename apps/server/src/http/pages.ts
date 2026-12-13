import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { FastifyInstance } from "fastify";
import fastifyStatic from "@fastify/static";
import { sessionStreamerId } from "./session.js";

const WEB_BUILD = fileURLToPath(new URL("../../../web/dist/", import.meta.url));
const PUBLIC_DIR = fileURLToPath(new URL("../../public/", import.meta.url));

/**
 * Serves the pages. The landing page, dashboard and queue are the React app in
 * apps/web, served from its build. The OBS overlay is a single plain page so it
 * stays as light as possible inside OBS; privacy and terms are plain pages too.
 */
export function registerPages(app: FastifyInstance, contactEmail: string | undefined): void {
  void app.register(fastifyStatic, { root: PUBLIC_DIR, serve: false });

  app.get("/overlay", async (_request, reply) => reply.sendFile("overlay.html", PUBLIC_DIR));
  app.get("/theme.js", async (_request, reply) => reply.sendFile("theme.js", PUBLIC_DIR));

  const contact = contactEmail
    ? `<a href="mailto:${escapeHtml(contactEmail)}">${escapeHtml(contactEmail)}</a>`
    : "the email address that will appear here soon";
  for (const page of ["privacy", "terms"]) {
    const html = readFileSync(`${PUBLIC_DIR}${page}.html`, "utf8").replaceAll("{{CONTACT}}", contact);
    app.get(`/${page}`, async (_request, reply) => reply.type("text/html").send(html));
  }

  if (!existsSync(WEB_BUILD)) {
    const notBuilt = "The web app is not built yet. Run: npm run build";
    app.get("/", async (_request, reply) => reply.code(503).send(notBuilt));
    app.get("/dashboard", async (_request, reply) => reply.code(503).send(notBuilt));
    app.get("/moderate", async (_request, reply) => reply.code(503).send(notBuilt));
    app.get("/mod", async (_request, reply) => reply.code(503).send(notBuilt));
    return;
  }

  void app.register(fastifyStatic, { root: `${WEB_BUILD}assets`, prefix: "/assets/", decorateReply: false });

  app.get("/", async (request, reply) =>
    sessionStreamerId(request) ? reply.redirect("/dashboard") : reply.sendFile("index.html", WEB_BUILD),
  );
  app.get("/dashboard", async (request, reply) =>
    sessionStreamerId(request) ? reply.sendFile("dashboard.html", WEB_BUILD) : reply.redirect("/"),
  );
  app.get("/moderate", async (_request, reply) => reply.sendFile("moderate.html", WEB_BUILD));
  // Same page; without a key it asks moderators to log in and lists the channels they moderate.
  app.get("/mod", async (_request, reply) => reply.sendFile("moderate.html", WEB_BUILD));
}

function escapeHtml(text: string): string {
  return text.replace(/[&<>"]/g, (char) => `&#${char.charCodeAt(0)};`);
}
