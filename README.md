# ChatSwarm

Let your viewers prompt your AI. Viewers donate, cheer, Super Chat or gift Kicks with `!swarm <idea>`, moderators approve it, and the streamer's own AI agent (Claude Code, Codex, anything that speaks MCP) builds it live.

Free for streamers at [chatswarm.app](https://chatswarm.app), on Twitch and Kick. You can also run your own.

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

Open http://localhost:3000 and click **Log in as a test streamer**. The dashboard has everything on one page:

1. **Connections** – your channels (Twitch, Kick, YouTube) and tip service (Streamlabs, StreamElements).
2. **Chat's AI** – connect Claude Code or Codex, in the app or the CLI, and start a separate session for chat in your project's folder. The Claude Code CLI setup is the safest: it has no web access and stays inside that folder.
3. **Links** – add the alert to OBS as a Browser Source and the queue as a Custom Browser Dock.
4. **Price and rules** – keyword, lowest tip per currency, how many ideas may wait, chat bot.
5. **Try it for free** – send a test idea, approve it in the queue and watch the AI build it.
6. **Mods** – who may use your queue. Twitch mods are added by themselves, Kick mods after they chat once.

Real platforms need their OAuth apps in `.env`; `.env.example` lists each one with its redirect URL.

## The ChatSwarm bot

One bot account per platform talks in every streamer's chat. To connect them on your own server:

1. Log in to ChatSwarm and open `/admin`. It shows your account ID.
2. Set that ID as `ADMIN_ACCOUNT_ID` and restart the server. You are now the server owner.
3. Open `/auth/twitch_bot` and `/auth/kick_bot` once each and log in with the bot's account.

Streamers should `/mod` the bot in their chat.

Moderators and the broadcaster can use, in chat:

```
!approve 12   !skip 12   !undo 12   !swarmblock 12   !pause   !resume
```

The bot never repeats an idea before a moderator approved it, so trolls can't make it say anything. `!swarmblock 12` ignores every future idea from the viewer of #12. Auto-approve only works when the server has an `ANTHROPIC_API_KEY` for the AI safety check.

Viewers who type `!swarm` get a short explanation with a link to the streamer's public page (`/<platform>/<login>`), at most once a minute.

## How the code is organized

Deep modules with small interfaces; platform details stay inside the file that talks to that platform.

- `packages/core` – shared types and rules: donations, prompts, which status changes are allowed, and the shapes the API and web app share.
- `apps/server` – the backend (Fastify):
  - `queue.ts` – everything that happens to a prompt, plus pause, panic and undo. The only code that changes prompts.
  - `swarms.ts` – runs one queue per streamer and rebuilds its connections when accounts or settings change.
  - `accounts.ts` – streamers, settings, access keys, platform logins, donation tools and token refresh. Secrets are encrypted (`secrets.ts`).
  - `oauth.ts` – one OAuth implementation; the differences between services are a table.
  - `moderators.ts` – who may moderate whose queue, learned from the platforms or added by hand.
  - `connectors/` – one file per donation source, each emitting the shared `Donation` type.
  - `chat/` – the chat bot and its connection to each platform.
  - `safety.ts`, `mcp.ts` – safety check and the endpoint for the streamer's AI.
  - `retention.ts` – deletes ideas and donation records after 90 days.
  - `http/` – pages, auth, dashboard API, live API, public channel page, admin page and webhooks.
  - `public/overlay.html` – the OBS overlay, kept as one plain page so it is light inside OBS.
- `apps/web` – the React app (Vite): landing page, dashboard, queue and public channel page. The server serves its build, so everything runs on one port.

## Logins and keys

People log in. Streamers and moderators open the queue at `/mod` with their Twitch or Kick account, and the server owner sees every streamer at `/admin`.

OBS and the AI can't log in, so each streamer has three secret links for them. The dashboard copies them without showing them and resets them in one click:

| Link                      | For          | Can                                      |
| ------------------------- | ------------ | ---------------------------------------- |
| Queue (`/moderate?key=`)  | the OBS dock | approve, skip, block, undo, pause, panic |
| Overlay (`/overlay?key=`) | OBS alerts   | read approved ideas                      |
| AI (`/mcp`, bearer token) | the AI       | receive approved ideas, report progress  |

The AI key goes in an `Authorization: Bearer` header; `/mcp?key=` works too, for clients that only take a URL. Approved ideas (never pending ones) are public at `/<platform>/<login>`.

## Run your own

### On a server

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

### With Docker on your computer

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
