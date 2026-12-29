import { existsSync, readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import type { FastifyInstance } from "fastify";
import fastifyStatic from "@fastify/static";
import { PUBLIC_DIR, WEB_BUILD } from "../paths.js";
import { escapeHtml, withLinkPreview } from "./link-preview.js";
import type { Sessions } from "./session.js";

/** Files served as they are, each at its own name. */
const PUBLIC_FILES = [
  "theme.js",
  "robots.txt",
  "logo.svg",
  "favicon.svg",
  "favicon.ico",
  "apple-touch-icon.png",
  "og.png",
  "demo.mp4",
  "demo.jpg",
  "demo-tall.mp4",
  "demo-tall.jpg",
];

interface PageOptions {
  sessions: Sessions;
  publicUrl: string;
  contactEmail: string | undefined;
}

/**
 * Serves the pages. The landing page, dashboard and queue are the React app in
 * apps/web, served from its build. The OBS overlay is a single plain page so it
 * stays as light as possible inside OBS; privacy and terms are plain pages too.
 */
export function registerPages(app: FastifyInstance, { sessions, publicUrl, contactEmail }: PageOptions): void {
  void app.register(fastifyStatic, { root: PUBLIC_DIR, serve: false });

  /** For uptime monitors: answers as long as the server runs. */
  app.get("/health", async () => ({ ok: true }));
  app.get("/overlay", async (_request, reply) => reply.sendFile("overlay.html", PUBLIC_DIR));
  for (const file of PUBLIC_FILES) {
    app.get(`/${file}`, async (_request, reply) => reply.sendFile(file, PUBLIC_DIR));
  }

  const notFound = readFileSync(`${PUBLIC_DIR}not-found.html`, "utf8");
  app.setNotFoundHandler(async (request, reply) => {
    reply.code(404);
    return request.headers.accept?.includes("text/html") ? reply.type("text/html").send(notFound) : { error: "Not found" };
  });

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

  app.get("/", async (request, reply) => {
    if (await sessions.accountId(request)) return reply.redirect("/dashboard");
    const page = withLinkPreview(await readFile(`${WEB_BUILD}index.html`, "utf8"), {
      title: "ChatSwarm: let your viewers prompt your AI",
      description: "Viewers tip with !swarm and an idea. Mods approve it. Your AI builds it live on stream. Free for streamers.",
      url: `${publicUrl}/`,
      image: `${publicUrl}/og.png`,
    });
    return reply.type("text/html").send(page);
  });
  app.get("/dashboard", async (request, reply) =>
    (await sessions.accountId(request)) ? reply.sendFile("dashboard.html", WEB_BUILD) : reply.redirect("/"),
  );
  app.get("/moderate", async (_request, reply) => reply.sendFile("moderate.html", WEB_BUILD));
  // Same page; without a key it asks moderators to log in and lists the channels they moderate.
  app.get("/mod", async (_request, reply) => reply.sendFile("moderate.html", WEB_BUILD));
}
