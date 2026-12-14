# ChatSwarm

Stream viewers send paid messages (tips, bits, Kicks) starting with `!swarm <idea>`. Moderators approve them, an alert shows on stream, and the streamer's own AI (Claude Code, Codex or the Claude app, through MCP) builds the idea live. Free for streamers. Live at https://chatswarm.app.

## Commands

- `npm test` — all tests (vitest). Run before every commit.
- `npm run typecheck` — server, core and web. Run before every commit.
- `npm run build` — web (Vite) and server (esbuild, `apps/server/dist/index.js`).
- `npm run dev` — web in watch mode plus the server with tsx watch; reads `.env` in the repo root.
- `npm start` — the compiled server. Without `DATABASE_URL` it uses PGlite in `.data/`.
- Dev login without OAuth: `http://localhost:3000/auth/dev` (on by default outside production; `CHATSWARM_DEV_MODE` overrides).

## Layout

- `packages/core` — shared types and pure logic: prompts, donations, rules, `cleanViewerName`, `publicIdea`, `overlayIdea`.
- `apps/server` — Fastify 5. Key modules:
  - `queue.ts` — `PromptQueue`, the state machine for one streamer's ideas (receive, approve, block viewers, hand work to the AI, lost-delivery recovery).
  - `swarms.ts` — one running swarm per streamer: connectors, chat bots, status for the dashboard.
  - `connectors/` — one file per platform: Twitch, Kick (webhooks), YouTube, StreamElements (Astro), Streamlabs.
  - `chat/bot.ts` — chat replies and mod commands (`!approve`, `!skip`, `!undo`, `!swarmblock`, `!pause`, `!resume`).
  - `mcp.ts` — MCP server for the streamer's AI: `wait_for_next_prompt` (50s long-poll), `report_progress`.
  - `http/` — routes: dashboard, live queue (WebSocket), auth, public channel page, admin, pages.
  - `safety.ts` — built-in rules plus an optional Claude Haiku check (`ANTHROPIC_API_KEY`).
  - `db.ts` — idempotent migrations, Postgres (`pg`) or PGlite.
- `apps/web` — React 19 + Vite, multi-page: landing, dashboard, moderate (`/mod`), channel (`/twitch/<login>`).
- `apps/server/public` — overlay, privacy, terms, theme.js (served as-is).

## Deploy

- Render web service `chatswarm`, branch `main`, Frankfurt. Pushing to `main` deploys. Build: `npm ci --include=dev && npm run build`. Start: `npm start`. Health check: `/health`.
- Database: Neon Postgres (Frankfurt) via `DATABASE_URL`.
- Domain `chatswarm.app` (Hostinger DNS → Render).
- Secrets live only in the Render Environment and the local `.env`.

## Rules

- **Git:** commit as `ayb-0 <368584826+ayb-0@users.noreply.github.com>`. No `Co-Authored-By` or other AI trailers. Branch is `main`.
- **Push:** ask before `git push`; a push deploys to production.
- **Secrets:** never print, log, commit or paste secrets. Never read `.env`. Never change or rotate `ENCRYPTION_KEY`: every stored token is encrypted with it.
- **Privacy:** no real name or personal email anywhere public (code, commits, pages, README). The public identity is `ayb-0`.
- **Line endings:** the working tree on Windows uses CRLF; let git handle it, don't mass-convert files.
- **Code style:** follow "A Philosophy of Software Design" (Ousterhout): deep modules with small interfaces, hide complexity, comments that explain why and what a module promises, no shallow pass-through layers. Clean structure over cleverness.
- **User-facing text** (dashboard, bot, pages): short, plain sentences, few commas, no hype. Stream language, not corporate language.
- **Tests:** add or update tests with every behaviour change. The end-to-end test in `apps/server/test/end-to-end.test.ts` covers the HTTP and MCP surface.
- **Viewer ideas are untrusted text.** Never let them reach chat, the overlay or the AI without the safety check and a moderator (or AI-reviewed auto-approve).

## Not now

YouTube is deferred (Google verification). Sponsored prompts come later. Keep features small; don't add extras that weren't asked for.
