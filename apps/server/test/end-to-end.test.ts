import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import type { FastifyInstance } from "fastify";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { Prompt } from "@chatswarm/core";
import { Accounts } from "../src/accounts.js";
import { KickWebhooks } from "../src/connectors/kick.js";
import { openDatabase, type Database } from "../src/db.js";
import { createApp, createLogger } from "../src/http/app.js";
import { Secrets } from "../src/secrets.js";
import { Swarms } from "../src/swarms.js";
import { oauthProvider } from "../src/oauth.js";
import { Moderators } from "../src/moderators.js";

let db: Database;
let app: FastifyInstance;
let accounts: Accounts;
let moderators: Moderators;
let baseUrl: string;
let cookie = "";
const ADMIN_ID = randomUUID();
/** The server owner's session. */
let adminCookie = "";

beforeAll(async () => {
  process.env.LOG_LEVEL = "silent";
  db = await openDatabase(undefined);
  const log = createLogger();
  accounts = new Accounts(db, new Secrets("test-encryption-key"), {});
  const kickWebhooks = new KickWebhooks();
  moderators = new Moderators(db);
  const swarms = new Swarms({
    db,
    accounts,
    moderators,
    safety: async () => ({ level: "ok" }),
    kickWebhooks,
    twitchClient: undefined,
    bots: {},
    publicUrl: "http://localhost",
    log,
  });
  app = await createApp({
    db,
    accounts,
    moderators,
    swarms,
    // Only a bot login, to check it is locked to the server owner. Starting a login makes no network calls.
    oauth: { kick_bot: oauthProvider("kick_bot", { clientId: "id", clientSecret: "secret" }) },
    kickWebhooks,
    bots: {},
    publicUrl: "http://localhost",
    contactEmail: "hello@example.com",
    sessionSecret: "test-session-secret-123",
    adminAccountId: ADMIN_ID,
    devMode: true,
    aiSafety: false,
    log,
  });
  await app.listen({ port: 0, host: "127.0.0.1" });
  baseUrl = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`;

  const login = await fetch(`${baseUrl}/auth/dev`, { redirect: "manual" });
  cookie = login.headers.get("set-cookie")!.split(";")[0]!;
  await db.query("INSERT INTO streamers (id, display_name, settings, keys, streaming) VALUES ($1, 'Owner', '{}', '', false)", [
    ADMIN_ID,
  ]);
  adminCookie = `chatswarm_session=${encodeURIComponent(app.signCookie(ADMIN_ID))}`;
});

afterAll(async () => {
  await app.close();
  await db.close();
});

async function call<T = unknown>(
  method: string,
  path: string,
  body?: unknown,
  withSession = true,
): Promise<{ status: number; data: T }> {
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers: { ...(body ? { "content-type": "application/json" } : {}), ...(withSession ? { cookie } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  return { status: response.status, data: (await response.json().catch(() => ({}))) as T };
}

interface Me {
  streamer: { displayName: string; settings: { rules: Record<string, unknown> } };
  links: { dock: string; overlay: string; mcp: string };
}

const keyOf = (url: string) => new URL(url).searchParams.get("key")!;

async function connectAgent(mcpUrl: string) {
  const client = new Client({ name: "test-agent", version: "0.0.0" });
  const url = new URL(mcpUrl);
  await client.connect(new StreamableHTTPClientTransport(new URL(`${baseUrl}/mcp${url.search}`)));
  return client;
}

function textOf(result: Awaited<ReturnType<Client["callTool"]>>): string {
  return (result.content as { type: string; text: string }[])[0]!.text;
}

describe("ChatSwarm end to end", () => {
  it("logs a streamer in and gives them their links", async () => {
    const { status, data } = await call<Me>("GET", "/api/me");
    expect(status).toBe(200);
    expect(data.streamer.displayName).toBe("Test streamer");
  });

  it("tells the web app which features the server offers", async () => {
    const { data } = await call<{ logins: Record<string, boolean>; devMode: boolean }>("GET", "/api/features", undefined, false);
    expect(data).toMatchObject({ logins: { twitch: false, youtube: false, kick: false }, devMode: true });
  });

  it("tells only streamers whether the AI safety check is on", async () => {
    expect((await call("GET", "/api/features", undefined, false)).data).not.toHaveProperty("aiSafety");
    expect((await call("GET", "/api/me")).data).toHaveProperty("aiSafety", false);
  });

  it("does not show internal errors to visitors", async () => {
    // Postgres refuses a zero byte, which makes the query itself fail.
    const broken = await call("GET", "/api/channel/twitch/%00", undefined, false);
    expect(broken).toEqual({ status: 500, data: { error: "Something went wrong. Try again." } });
  });

  it("tells the homepage who is logged in, and shows it to them too", async () => {
    expect((await call("GET", "/api/session")).data).toEqual({ loggedIn: true });
    expect((await call("GET", "/api/session", undefined, false)).data).toEqual({ loggedIn: false });
    const home = await fetch(`${baseUrl}/`, { redirect: "manual", headers: { cookie } });
    expect(home.headers.get("location")).toBeNull();
  });

  it("shows directions when the AI link is opened in a browser", async () => {
    const response = await fetch(`${baseUrl}/mcp?key=anything`, { headers: { accept: "text/html" } });
    expect(await response.text()).toContain("This link is for your AI");
  });

  it("serves privacy and terms with the contact email", async () => {
    for (const page of ["/privacy", "/terms"]) {
      expect(await (await fetch(`${baseUrl}${page}`)).text()).toContain("mailto:hello@example.com");
    }
  });

  it("serves the icons and the link preview image", async () => {
    for (const [file, type] of [
      ["logo.svg", "image/svg+xml"],
      ["favicon.svg", "image/svg+xml"],
      ["favicon.ico", "image/"],
      ["apple-touch-icon.png", "image/png"],
      ["og.png", "image/png"],
      ["demo.jpg", "image/jpeg"],
      ["demo.mp4", "video/mp4"],
      ["demo-tall.jpg", "image/jpeg"],
      ["demo-tall.mp4", "video/mp4"],
    ]) {
      const response = await fetch(`${baseUrl}/${file}`);
      expect(response.status).toBe(200);
      expect(response.headers.get("content-type")).toContain(type);
    }
  });

  it("shows people a page and programs JSON when nothing is there", async () => {
    const page = await fetch(`${baseUrl}/nope`, { headers: { accept: "text/html" } });
    expect(page.status).toBe(404);
    expect(await page.text()).toContain("Nothing here");
    expect(await call("GET", "/api/nope")).toEqual({ status: 404, data: { error: "Not found" } });
  });

  it("only lets the server owner connect a bot account", async () => {
    expect((await call("GET", "/auth/kick_bot")).status).toBe(403);
    expect((await call("GET", "/auth/kick_bot", undefined, false)).status).toBe(403);
    const owner = await fetch(`${baseUrl}/auth/kick_bot`, { redirect: "manual", headers: { cookie: adminCookie } });
    expect(owner.headers.get("location")).toContain("id.kick.com");
  });

  it("refuses the dashboard API without a session", async () => {
    expect((await call("GET", "/api/me", undefined, false)).status).toBe(401);
  });

  it("shows stats", async () => {
    const { status, data } = await call<{ prompts: number }>("GET", "/api/stats");
    expect(status).toBe(200);
    expect(data.prompts).toBe(0);
  });

  it("takes a test prompt through approval to the AI and back", async () => {
    const { data: me } = await call<Me>("GET", "/api/me");
    const { data: prompt } = await call<Prompt>("POST", "/api/test-prompt", { text: "make the floor lava" });
    expect(prompt.status).toBe("pending");

    const agent = await connectAgent(me.links.mcp);
    const waiting = agent.callTool({ name: "wait_for_next_prompt", arguments: { wait_seconds: 5 } });

    const modKey = keyOf(me.links.dock);
    const approved = await call<Prompt>("POST", `/api/queue/${prompt.id}/approve?key=${modKey}`, undefined, false);
    expect(approved.data.status).toBe("approved");

    const task = textOf(await waiting);
    expect(task).toContain("make the floor lava");
    expect(task).toContain(prompt.id);
    expect(task).toContain("Make it fit this project");
    // One open-ended idea must not hold up everyone who tipped after it.
    expect(task).toContain("one solid pass");
    // The streamer may be coding in the same project: the AI must leave their work alone.
    expect(task).toContain("commit only the files you changed");

    await agent.callTool({ name: "report_progress", arguments: { prompt_id: prompt.id, status: "building" } });
    const done = await agent.callTool({ name: "report_progress", arguments: { prompt_id: prompt.id, status: "done" } });
    expect(textOf(done)).toContain("done");
    await agent.close();
  });

  it("does not let the overlay key moderate or the moderator key act as the AI", async () => {
    const { data: me } = await call<Me>("GET", "/api/me");
    const overlayKey = keyOf(me.links.overlay);
    expect((await call("POST", `/api/queue/pause?key=${overlayKey}`, {}, false)).status).toBe(403);

    const response = await fetch(`${baseUrl}/mcp?key=${keyOf(me.links.dock)}`, { method: "POST" });
    expect(response.status).toBe(401);
  });

  it("shows the overlay only approved ideas, without moderation details", async () => {
    const { data: me } = await call<Me>("GET", "/api/me");
    const { data: pending } = await call<Prompt>("POST", "/api/test-prompt", { text: "nobody approved me" });
    const { data: shown } = await call<Prompt>("POST", "/api/test-prompt", { text: "approved for the overlay" });
    await call("POST", `/api/queue/${shown.id}/approve?key=${keyOf(me.links.dock)}`, undefined, false);

    const socket = new WebSocket(`${baseUrl.replace("http", "ws")}/live?key=${keyOf(me.links.overlay)}`);
    const snapshot = await new Promise<{ prompts: Record<string, unknown>[] }>((resolve) =>
      socket.addEventListener("message", (event) => resolve(JSON.parse(String(event.data)))),
    );
    socket.close();

    const ids = snapshot.prompts.map((p) => p.id);
    expect(ids).toContain(shown.id);
    expect(ids).not.toContain(pending.id);
    expect(JSON.stringify(snapshot)).not.toContain("moderator");
    expect(snapshot.prompts.every((p) => !("safety" in p) && !("history" in p))).toBe(true);
  });

  it("saves rules and applies them to new prompts", async () => {
    const { data: me } = await call<Me>("GET", "/api/me");
    const settings = {
      rules: { ...me.streamer.settings.rules, keyword: "!build" },
      autoApprove: false,
      chatBot: true,
      queueLimit: 5,
    };
    expect((await call("PUT", "/api/settings", settings)).status).toBe(200);

    const { data: prompt } = await call<Prompt>("POST", "/api/test-prompt", { text: "add cars" });
    expect(prompt.text).toBe("add cars");
    expect((await call<Me>("GET", "/api/me")).data.streamer.settings.rules.keyword).toBe("!build");
  });

  it("rejects invalid rules", async () => {
    const { data: me } = await call<Me>("GET", "/api/me");
    const settings = {
      rules: { ...me.streamer.settings.rules, keyword: "swarm" },
      autoApprove: false,
      chatBot: true,
      queueLimit: 5,
    };
    expect((await call("PUT", "/api/settings", settings)).status).toBe(400);
  });

  it("invalidates old links after a reset", async () => {
    const { data: before } = await call<Me>("GET", "/api/me");
    await call("POST", "/api/keys/reset");
    const oldKey = keyOf(before.links.dock);
    expect((await call("POST", `/api/queue/pause?key=${oldKey}`, {}, false)).status).toBe(403);
  });
});

describe("Moderators", () => {
  const tokens = { accessToken: "token" };

  /** A moderator logs in through the mod page: their account gets no swarm of its own. */
  async function modSession(login: string): Promise<{ id: string; cookie: string }> {
    const id = await accounts.login("twitch", { id: `id-${login}`, login, displayName: login }, tokens, undefined, {
      asModerator: true,
    });
    return { id, cookie: `chatswarm_session=${encodeURIComponent(app.signCookie(id))}` };
  }

  async function as<T>(session: string, method: string, path: string, body?: unknown) {
    const response = await fetch(`${baseUrl}${path}`, {
      method,
      headers: { cookie: session, ...(body ? { "content-type": "application/json" } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    return { status: response.status, data: (await response.json().catch(() => ({}))) as T };
  }

  it("lets a mod the streamer added use the queue under their own name, until removed", async () => {
    const { data: me } = await call<{ streamer: { id: string } }>("GET", "/api/me");
    const channel = me.streamer.id;
    const mod = await modSession("ModGuy");

    expect((await as(mod.cookie, "POST", `/api/queue/pause?channel=${channel}`)).status).toBe(403);
    expect((await accounts.allStreamerIds()).includes(mod.id)).toBe(false);

    await call("POST", "/api/moderators", { platform: "twitch", login: "@ModGuy" });
    const { data } = await as<{ channels: { streamerId: string }[] }>(mod.cookie, "GET", "/api/mod/channels");
    expect(data.channels.map((c) => c.streamerId)).toEqual([channel]);

    const { data: test } = await call<Prompt>("POST", "/api/test-prompt", { text: "add a mod-approved hat" });
    const approved = await as<Prompt>(mod.cookie, "POST", `/api/queue/${test.id}/approve?channel=${channel}`);
    expect(approved.status).toBe(200);
    expect(approved.data.history.at(-1)?.by).toEqual({ kind: "moderator", name: "ModGuy" });

    await call("DELETE", "/api/moderators", { platform: "twitch", login: "modguy" });
    expect((await as(mod.cookie, "POST", `/api/queue/pause?channel=${channel}`)).status).toBe(403);
  });

  it("opens the streamer's own queue through their login, without a key", async () => {
    const { data: me } = await call<{ streamer: { id: string } }>("GET", "/api/me");
    const { data } = await call<{ channels: { streamerId: string }[] }>("GET", "/api/mod/channels");
    expect(data.channels.map((c) => c.streamerId)).toEqual([me.streamer.id]);
    expect((await call("POST", `/api/queue/resume?channel=${me.streamer.id}`)).status).toBe(200);
    expect((await call("POST", `/api/queue/resume?channel=${me.streamer.id}`, undefined, false)).status).toBe(403);
  });

  it("ties a mod added by name to their account, so a rename keeps access and the old name gives none", async () => {
    const { data: me } = await call<{ streamer: { id: string } }>("GET", "/api/me");
    const channel = me.streamer.id;
    await call("POST", "/api/moderators", { platform: "twitch", login: "renamer" });
    const mod = await modSession("renamer");
    expect((await as(mod.cookie, "POST", `/api/queue/pause?channel=${channel}`)).status).toBe(200);

    // The mod renames; someone else then takes the old name.
    await db.query("UPDATE platform_accounts SET login = 'renamed' WHERE platform_user_id = 'id-renamer'");
    const squatter = await accounts.login(
      "twitch",
      { id: "id-squatter", login: "renamer", displayName: "renamer" },
      tokens,
      undefined,
      {
        asModerator: true,
      },
    );
    const squatterCookie = `chatswarm_session=${encodeURIComponent(app.signCookie(squatter))}`;

    expect((await as(mod.cookie, "POST", `/api/queue/pause?channel=${channel}`)).status).toBe(200);
    expect((await as(squatterCookie, "POST", `/api/queue/pause?channel=${channel}`)).status).toBe(403);
    expect((await call("POST", `/api/queue/resume?channel=${channel}`)).status).toBe(200);
  });

  it("learns mods from chat badges and the platform list, but never overrides a manual choice", async () => {
    const streamer = await accounts.create("Badge streamer");
    const kickMod = { id: "k1", login: "KickMod" };

    await moderators.seenInChat(streamer, "kick", kickMod, true);
    expect(await moderators.list(streamer)).toEqual([{ platform: "kick", login: "kickmod", source: "chat" }]);
    await moderators.seenInChat(streamer, "kick", kickMod, false);
    expect(await moderators.list(streamer)).toEqual([]);

    await moderators.add(streamer, "twitch", "trusted");
    await moderators.syncFromPlatform(streamer, "twitch", [{ id: "t1", login: "TwitchMod" }]);
    await moderators.seenInChat(streamer, "twitch", { id: "t2", login: "trusted" }, false);
    expect((await moderators.list(streamer)).map((m) => `${m.login}:${m.source}`)).toEqual([
      "trusted:manual",
      "twitchmod:platform",
    ]);

    await moderators.syncFromPlatform(streamer, "twitch", []);
    expect((await moderators.list(streamer)).map((m) => m.login)).toEqual(["trusted"]);
  });

  it("leaves the database alone while the platform's list stays the same", async () => {
    const streamer = await accounts.create("Quiet streamer");
    const mods = [{ id: "q1", login: "QuietMod" }];
    await moderators.syncFromPlatform(streamer, "twitch", mods);

    const query = vi.spyOn(db, "query");
    await moderators.syncFromPlatform(streamer, "twitch", mods);
    expect(query).not.toHaveBeenCalled();
    query.mockRestore();

    // Removed by hand but still a mod on Twitch: the next sync adds them back.
    await moderators.remove(streamer, "twitch", "quietmod");
    await moderators.syncFromPlatform(streamer, "twitch", mods);
    expect((await moderators.list(streamer)).map((m) => m.login)).toEqual(["quietmod"]);
  });

  it("remembers the bot's name until another bot is connected", async () => {
    const connect = (login: string) => accounts.setBot("youtube", { id: login, login, displayName: login }, tokens);
    await connect("first_bot");
    expect(await accounts.botLogin("youtube")).toBe("first_bot");

    const query = vi.spyOn(db, "query");
    await accounts.botLogin("youtube");
    expect(query).not.toHaveBeenCalled();
    query.mockRestore();

    await connect("second_bot");
    expect(await accounts.botLogin("youtube")).toBe("second_bot");
  });
});

describe("Status, public page and admin", () => {
  it("answers the health check", async () => {
    expect(await (await fetch(`${baseUrl}/health`)).json()).toEqual({ ok: true });
  });

  it("shows the AI as connected once it calls in with a bearer token", async () => {
    const { data: me } = await call<Me>("GET", "/api/me");
    const ai = async () =>
      (await call<{ connections: { id: string; state: string }[] }>("GET", "/api/status")).data.connections.find(
        (c) => c.id === "ai",
      );

    const client = new Client({ name: "header-agent", version: "0.0.0" });
    const transport = new StreamableHTTPClientTransport(new URL(`${baseUrl}/mcp`), {
      requestInit: { headers: { authorization: `Bearer ${keyOf(me.links.mcp)}` } },
    });
    await client.connect(transport);
    expect((await ai())?.state).toBe("ok");

    // Moderators see it in their queue too.
    const socket = new WebSocket(`${baseUrl.replace("http", "ws")}/live?key=${keyOf(me.links.dock)}`);
    const connected = await new Promise<boolean>((resolve) =>
      socket.addEventListener("message", (event) => {
        const message = JSON.parse(String(event.data)) as { type: string; connected: boolean };
        if (message.type === "agent") resolve(message.connected);
      }),
    );
    expect(connected).toBe(true);
    socket.close();
    await client.close();
  });

  it("shows approved ideas on the public page, never pending ones", async () => {
    const [streamer] = await db.query<{ id: string }>("SELECT id FROM streamers WHERE display_name = 'Test streamer'");
    await db.query(
      `INSERT INTO platform_accounts (platform, platform_user_id, streamer_id, login, display_name, tokens)
       VALUES ('twitch', 'public-1', $1, 'TestStreamer', 'TestStreamer', 'unused')`,
      [streamer!.id],
    );
    const { data: me } = await call<Me>("GET", "/api/me");
    const { data: secret } = await call<Prompt>("POST", "/api/test-prompt", { text: "still pending" });
    const { data: shown } = await call<Prompt>("POST", "/api/test-prompt", { text: "approved idea" });
    await call("POST", `/api/queue/${shown.id}/approve?key=${keyOf(me.links.dock)}`, undefined, false);

    const { status, data } = await call<{ ideas: { number: number; text: string; status: string }[] }>(
      "GET",
      "/api/channel/twitch/teststreamer",
      undefined,
      false,
    );
    expect(status).toBe(200);
    expect(data.ideas.map((i) => i.text)).toContain("approved idea");
    expect(data.ideas.map((i) => i.number)).not.toContain(secret.number);
    expect((await call("GET", "/api/channel/twitch/nobody", undefined, false)).status).toBe(404);
  });

  it("connects Streamlabs with a pasted token, stored encrypted", async () => {
    // Never the real Streamlabs: this only checks what the server does with the token.
    vi.stubGlobal(
      "WebSocket",
      class extends EventTarget {
        close() {}
      },
    );
    const token = "pasted-socket-token-123456";
    const tools = async () =>
      (await call<{ streamer: { donationTools: string[] } }>("GET", "/api/me")).data.streamer.donationTools;
    try {
      expect((await call("PUT", "/api/tools/streamlabs", { token: "short" })).status).toBe(400);
      expect((await call("PUT", "/api/tools/streamlabs", { token }, false)).status).toBe(401);
      expect(await tools()).not.toContain("streamlabs");

      expect((await call("PUT", "/api/tools/streamlabs", { token: ` ${token} ` })).status).toBe(200);
      expect(await tools()).toContain("streamlabs");
      const [row] = await db.query<{ streamer_id: string; secret: string }>(
        "SELECT streamer_id, secret FROM donation_tools WHERE tool = 'streamlabs'",
      );
      expect(row!.secret).not.toContain(token);
      expect(await accounts.donationToolToken(row!.streamer_id, "streamlabs")).toEqual({ token, type: "socket" });

      expect((await call("DELETE", "/api/tools/streamlabs")).status).toBe(200);
      expect(await tools()).not.toContain("streamlabs");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("tells a StreamElements overlay token apart from a JWT", async () => {
    const [streamer] = await db.query<{ id: string }>("SELECT id FROM streamers WHERE display_name = 'Test streamer'");
    const id = streamer!.id;
    await accounts.setDonationTool(id, "streamelements", { kind: "streamelements-token", token: "abcdef0123456789abcdef" });
    expect((await accounts.donationToolToken(id, "streamelements"))?.type).toBe("apikey");
    await accounts.setDonationTool(id, "streamelements", {
      kind: "streamelements-token",
      token: "eyJhbGci.eyJzdWIi.c2lnbmF0dXJl",
    });
    expect((await accounts.donationToolToken(id, "streamelements"))?.type).toBe("jwt");
  });

  it("only shows the admin page to the server owner", async () => {
    expect((await fetch(`${baseUrl}/admin`)).status).toBe(401);

    const streamer = await fetch(`${baseUrl}/admin`, { headers: { cookie } });
    expect(streamer.status).toBe(403);
    // Their own account ID, so an owner can find the one to put in the settings.
    const { data: me } = await call<{ streamer: { id: string } }>("GET", "/api/me");
    expect(await streamer.text()).toContain(me.streamer.id);

    const owner = await fetch(`${baseUrl}/admin`, { headers: { cookie: adminCookie } });
    expect(await owner.text()).toContain("Test streamer");
  });

  it("keeps addresses with keys out of the Referer header and our pages out of other sites", async () => {
    const queue = await fetch(`${baseUrl}/moderate`);
    expect(queue.headers.get("referrer-policy")).toBe("strict-origin");
    expect(queue.headers.get("content-security-policy")).toBe("frame-ancestors 'none'");
    expect((await fetch(`${baseUrl}/overlay`)).headers.get("content-security-policy")).toBeNull();
  });

  it("ends an open queue view after its key is reset", async () => {
    const { data: me } = await call<Me>("GET", "/api/me");
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    try {
      const socket = new WebSocket(`${baseUrl.replace("http", "ws")}/live?key=${keyOf(me.links.dock)}`);
      await new Promise((resolve) => socket.addEventListener("message", resolve, { once: true }));
      const closed = new Promise<number>((resolve) => socket.addEventListener("close", (event) => resolve(event.code)));
      await call("POST", "/api/keys/reset");
      vi.advanceTimersByTime(60_000);
      expect(await closed).toBe(4401);
    } finally {
      vi.useRealTimers();
    }
  });
});

// Last, because these create more "Test streamer" accounts that earlier tests would not expect.
describe("Sessions and limits", () => {
  const newAccount = async () => {
    const login = await fetch(`${baseUrl}/auth/dev`, { redirect: "manual" });
    return login.headers.get("set-cookie")!.split(";")[0]!;
  };
  const meWith = async (cookie: string) => (await fetch(`${baseUrl}/api/me`, { headers: { cookie } })).status;

  it("logs out on every device at once", async () => {
    const laptop = await newAccount();
    // Logging in again from another device: same account, second cookie.
    const again = await fetch(`${baseUrl}/auth/dev`, { redirect: "manual", headers: { cookie: laptop } });
    const desktop = again.headers.get("set-cookie")!.split(";")[0]!;
    expect(await meWith(laptop)).toBe(200);
    expect(await meWith(desktop)).toBe(200);

    await fetch(`${baseUrl}/auth/logout`, { method: "POST", headers: { cookie: laptop } });
    expect(await meWith(laptop)).toBe(401);
    expect(await meWith(desktop)).toBe(401);
  });

  it("keeps cookies from before session versions valid until the next logout", async () => {
    const current = await newAccount();
    const { value } = app.unsignCookie(decodeURIComponent(current.split("=")[1]!));
    const accountId = value!.split(":")[0]!;
    const old = `chatswarm_session=${encodeURIComponent(app.signCookie(accountId))}`;
    expect(await meWith(old)).toBe(200);

    await fetch(`${baseUrl}/auth/logout`, { method: "POST", headers: { cookie: current } });
    expect(await meWith(old)).toBe(401);
  });

  it("limits free test ideas per account", async () => {
    // A fresh account, so earlier tests do not use up its budget.
    const login = await fetch(`${baseUrl}/auth/dev`, { redirect: "manual" });
    const other = login.headers.get("set-cookie")!.split(";")[0]!;
    const send = (path: string, body: unknown) =>
      fetch(`${baseUrl}${path}`, {
        method: "POST",
        headers: { "content-type": "application/json", cookie: other },
        body: JSON.stringify(body),
      });

    expect((await send("/api/test-prompt", {})).status).toBe(400);
    expect((await send("/api/rehearsal", {})).status).toBe(200);
    for (let i = 0; i < 20; i++) expect((await send("/api/test-prompt", { text: `idea ${i}` })).status).toBe(200);
    expect((await send("/api/test-prompt", { text: "one too many" })).status).toBe(429);
  });
});
