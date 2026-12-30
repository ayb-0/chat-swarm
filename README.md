# ChatSwarm

Let your viewers prompt your AI. Viewers donate, cheer, Super Chat or gift Kicks with `!swarm <idea>`, moderators approve it, and the streamer's own AI agent (Claude Code, Codex, anything that speaks MCP) builds it live.

```
donation with "!swarm ..."  →  safety check  →  moderator approves  →  AI agent builds it over MCP
                                                                    →  glowing alert on stream
```

## Try it

Requires Node 22+. No `.env`, database or accounts needed.

```
npm install
npm run dev
```

Open http://localhost:3000 and click **Log in as a test streamer**. The dashboard walks you through the rest:

1. **Channels** – connect Twitch, YouTube or Kick.
2. **Donation tools** – connect Streamlabs or StreamElements.
3. **Rules** – keyword, minimum amounts, chat bot.
4. **Connect your AI** – add the MCP server and start a separate, restricted session for chat in your game project (Claude Code or Codex, in the app or the CLI).
5. **OBS** – add the overlay as a Browser Source and the queue as a Custom Browser Dock.
6. **Try it** – send a free test prompt, approve it in the queue, watch the AI build it.

Real platforms need their OAuth apps in `.env`; `.env.example` lists each one with its redirect URL.

## The ChatSwarm bot

One bot account talks in every streamer's Twitch chat. As the server owner, log in to ChatSwarm, open `/admin` to see your account ID and set it as `ADMIN_ACCOUNT_ID`. After a restart, open `/auth/twitch_bot` once and log in with the bot's Twitch account. Streamers should `/mod` the bot in their chat.

Moderators and the broadcaster can use, in chat:

```
!approve 12   !skip 12   !undo 12   !swarmblock 12   !pause   !resume
```

The bot never repeats an idea before a moderator approved it, so trolls can't make it say anything. `!swarmblock 12` ignores every future idea from the viewer of #12. Auto-approve only works when the server has an `ANTHROPIC_API_KEY` for the AI safety check.

Viewers who type `!swarm` get a short explanation with a link to the streamer's public page (`/twitch/<login>`), at most once a minute.

## How the code is organized

Deep modules with small interfaces; platform details stay inside the file that talks to that platform.

- `packages/core` – shared types and rules: donations, prompts, which status changes are allowed, and the shapes the API and web app share.
- `apps/server` – the backend (Fastify):
  - `queue.ts` – everything that happens to a prompt, plus pause, panic and undo. The only code that changes prompts.
  - `swarms.ts` – runs one queue per streamer and rebuilds its connections when accounts or settings change.
  - `accounts.ts` – streamers, settings, access keys, platform logins, donation tools and token refresh. Secrets are encrypted (`secrets.ts`).
  - `oauth.ts` – one OAuth implementation; the differences between services are a table.
  - `connectors/` – one file per donation source, each emitting the shared `Donation` type.
  - `chat/` – the chat bot and the Twitch bot connection.
  - `safety.ts`, `mcp.ts` – safety check and the endpoint for the streamer's AI.
  - `http/` – pages, auth, dashboard API, live API and webhooks.
  - `public/overlay.html` – the OBS overlay, kept as one plain page so it is light inside OBS.
- `apps/web` – the React app (Vite): landing page, dashboard and queue. The server serves its build, so everything runs on one port.

## Links and keys

Each streamer has three secret links, shown in the dashboard and resettable in one click:

| Link                      | Opens                    | Can                                     |
| ------------------------- | ------------------------ | --------------------------------------- |
| Queue (`/moderate?key=`)  | moderator page, OBS dock | approve, skip, undo, pause, panic       |
| Overlay (`/overlay?key=`) | OBS overlay              | read only                               |
| AI (`/mcp`, bearer token) | MCP endpoint             | receive approved ideas, report progress |

The AI key goes in an `Authorization: Bearer` header; `/mcp?key=` works too, for clients that only take a URL. Approved ideas (never pending ones) are public at `/<platform>/<login>`. The server owner sees every streamer at `/admin`, using their normal login.

## Production

### Render (free)

1. Create a free Postgres database at [neon.tech](https://neon.tech) (region Frankfurt) and copy its connection string.
2. In Render: New → Blueprint, pick this repo. `render.yaml` sets everything up and generates the secrets.
3. Paste the Neon connection string as `DATABASE_URL`. Add OAuth credentials when you have them (see `.env.example`).
4. Register `https://<your-app>.onrender.com/auth/<name>/callback` in each OAuth app.

Render checks `/health`. Prompts and donation records are deleted after 90 days. The server is compiled with esbuild (`npm run build`) and runs as plain JavaScript.

Free Render services sleep after 15 minutes without traffic. The OBS overlay and queue ping every few minutes, so ChatSwarm stays awake while a streamer has OBS open and wakes up (in about a minute) when they open it.

### Your own server

`deploy/` runs everything on one Linux server with Docker: HTTPS, the app, Postgres and a daily backup. Point your domain and its `www` name at the server first and open ports 80 and 443.

```
git clone https://github.com/ayb-0/chat-swarm.git
cd chat-swarm/deploy
cp .env.example .env     # fill it in
docker compose up -d --build
```

Backups are in `deploy/backups` and kept for two weeks. To put one back:

```
sh restore.sh backups/<file>.dump
```

To put the newest code live, run `sh update.sh` in `deploy/`. It makes a backup first and restarts ChatSwarm, so do it when nobody is streaming.

### Docker on your computer

```
docker compose up
```

runs ChatSwarm with Postgres on port 3000, without HTTPS. Set `PUBLIC_URL`, `SESSION_SECRET` and `ENCRYPTION_KEY`, and register `PUBLIC_URL/auth/<name>/callback` in each OAuth app. Kick webhooks go to `PUBLIC_URL/webhooks/kick`.

## Checks

```
npm test
npm run typecheck
npm run format
```

## License

ChatSwarm is open source under the [GNU AGPL v3](LICENSE). You can use, change and self-host it. If you run a changed version as a service for others, you must share your changes under the same license.
