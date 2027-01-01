import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { DEFAULT_SETTINGS } from "@chatswarm/core";
import { Accounts } from "../src/accounts.js";
import { KickWebhooks } from "../src/connectors/kick.js";
import { openDatabase, type Database } from "../src/db.js";
import { createLogger } from "../src/http/app.js";
import { Moderators } from "../src/moderators.js";
import { Secrets } from "../src/secrets.js";
import { Swarms } from "../src/swarms.js";

/** Stands in for the StreamElements socket; counts how often a connection is opened. */
class FakeSocket extends EventTarget {
  static opened = 0;
  constructor() {
    super();
    FakeSocket.opened++;
  }
  send() {}
  close() {}
}

let db: Database;
let accounts: Accounts;
let swarms: Swarms;

beforeAll(async () => {
  process.env.LOG_LEVEL = "silent";
  db = await openDatabase(undefined);
  accounts = new Accounts(db, new Secrets("test-key"), {});
  swarms = new Swarms({
    db,
    accounts,
    moderators: new Moderators(db),
    safety: async () => ({ level: "ok" }),
    kickWebhooks: new KickWebhooks(),
    twitchClient: undefined,
    bots: {},
    publicUrl: "http://localhost",
    log: createLogger(),
  });
});

afterEach(() => vi.unstubAllGlobals());
afterAll(async () => {
  await swarms.stopAll();
  await db.close();
});

describe("Swarms", () => {
  it("applies new rules without reconnecting, and reconnects when the chat bot is switched", async () => {
    vi.stubGlobal("WebSocket", FakeSocket);
    const id = await accounts.create("Streamer");
    await accounts.setDonationTool(id, "streamelements", { kind: "streamelements-token", token: "overlay-token-123456" });
    const swarm = await swarms.get(id);
    expect(FakeSocket.opened).toBe(1);

    const rules = { ...DEFAULT_SETTINGS.rules, keyword: "!build" };
    await accounts.updateSettings(id, { ...DEFAULT_SETTINGS, rules });
    await swarms.settingsChanged(id);
    expect(FakeSocket.opened).toBe(1);
    const donation = { source: "test", viewer: "v", money: { amount: 0, currency: "TEST" }, receivedAt: new Date() } as const;
    expect(await swarm.queue.receive({ ...donation, id: "1", message: "!build add cars" })).not.toBeNull();

    await accounts.updateSettings(id, { ...DEFAULT_SETTINGS, rules, chatBot: !DEFAULT_SETTINGS.chatBot });
    await swarms.settingsChanged(id);
    expect(FakeSocket.opened).toBe(2);
  });

  it("counts the AI as connected from its first call until it goes quiet", async () => {
    const swarm = await swarms.get(await accounts.create("Streamer"));
    expect(swarm.agentConnected()).toBe(false);
    swarm.agentSeen();
    expect(swarm.agentConnected()).toBe(true);

    const now = Date.now();
    vi.spyOn(Date, "now").mockReturnValue(now + 3 * 60_000);
    expect(swarm.agentConnected()).toBe(false);
    vi.restoreAllMocks();
  });
});
