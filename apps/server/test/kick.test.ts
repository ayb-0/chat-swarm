import { afterEach, describe, expect, it, vi } from "vitest";
import { createSign, generateKeyPairSync } from "node:crypto";
import type { Donation } from "@chatswarm/core";
import { KickWebhooks, kickConnector } from "../src/connectors/kick.js";

const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const publicPem = publicKey.export({ type: "spki", format: "pem" }).toString();

function sign(messageId: string, timestamp: string, body: string): string {
  return createSign("RSA-SHA256").update(`${messageId}.${timestamp}.${body}`).sign(privateKey, "base64");
}

async function startedConnector() {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) =>
      url.endsWith("/public-key")
        ? new Response(JSON.stringify({ data: { public_key: publicPem } }))
        : new Response("{}", { status: 200 }),
    ),
  );
  const donations: Donation[] = [];
  const webhook = new KickWebhooks();
  await kickConnector(webhook, 42, async () => "token").start(
    (donation) => donations.push(donation),
    () => {},
  );
  return { webhook, donations };
}

const body = JSON.stringify({
  broadcaster: { user_id: 42 },
  sender: { username: "kickfan" },
  gift: { amount: 500, message: "!swarm add a dragon" },
});
const timestamp = "2026-12-12T20:00:00Z";

afterEach(() => vi.unstubAllGlobals());

describe("Kick webhook", () => {
  it("accepts a correctly signed Kicks gift", async () => {
    const { webhook, donations } = await startedConnector();
    const status = await webhook.handle(
      {
        "kick-event-message-id": "01ABC",
        "kick-event-message-timestamp": timestamp,
        "kick-event-signature": sign("01ABC", timestamp, body),
        "kick-event-type": "kicks.gifted",
      },
      body,
    );
    expect(status).toBe(200);
    expect(donations[0]).toMatchObject({
      id: "01ABC",
      viewer: "kickfan",
      money: { amount: 500, currency: "KICKS" },
      message: "!swarm add a dragon",
    });
  });

  it("rejects a forged gift", async () => {
    const { webhook, donations } = await startedConnector();
    const forged = body.replace("500", "50000");
    const status = await webhook.handle(
      {
        "kick-event-message-id": "01ABC",
        "kick-event-message-timestamp": timestamp,
        "kick-event-signature": sign("01ABC", timestamp, body),
        "kick-event-type": "kicks.gifted",
      },
      forged,
    );
    expect(status).toBe(401);
    expect(donations).toHaveLength(0);
  });
});

describe("Kick chat webhook", () => {
  it("passes chat messages with moderator badges to the channel's listener", async () => {
    const { webhook } = await startedConnector();
    const messages: { user: string; isModerator: boolean; text: string }[] = [];
    webhook.listenToChat(42, (message) => messages.push(message));

    const chat = JSON.stringify({
      broadcaster: { user_id: 42 },
      sender: { user_id: 7, username: "modguy", identity: { badges: [{ type: "moderator" }] } },
      content: "!approve 3",
    });
    const status = await webhook.handle(
      {
        "kick-event-message-id": "01CHAT",
        "kick-event-message-timestamp": timestamp,
        "kick-event-signature": sign("01CHAT", timestamp, chat),
        "kick-event-type": "chat.message.sent",
      },
      chat,
    );
    expect(status).toBe(200);
    expect(messages).toEqual([{ user: "modguy", sender: { id: "7", login: "modguy" }, isModerator: true, text: "!approve 3" }]);
  });

  it("treats the streamer as a moderator in their own chat", async () => {
    const { webhook } = await startedConnector();
    const messages: { isModerator: boolean }[] = [];
    webhook.listenToChat(42, (message) => messages.push(message));

    const chat = JSON.stringify({
      broadcaster: { user_id: 42 },
      sender: { user_id: 42, username: "streamer" },
      content: "!pause",
    });
    await webhook.handle(
      {
        "kick-event-message-id": "01SELF",
        "kick-event-message-timestamp": timestamp,
        "kick-event-signature": sign("01SELF", timestamp, chat),
        "kick-event-type": "chat.message.sent",
      },
      chat,
    );
    expect(messages).toEqual([expect.objectContaining({ isModerator: true })]);
  });
});
