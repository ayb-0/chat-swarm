import { createVerify } from "node:crypto";
import type { IncomingHttpHeaders } from "node:http";
import type { FastifyBaseLogger } from "fastify";
import type { Donation } from "@chatswarm/core";
import type { ChatMessage } from "../chat/channel.js";
import type { Connector } from "./connector.js";

const API = "https://api.kick.com/public/v1";
/** Anyone can send us a wrong signature, so those may not make us ask Kick for its key more often than this. */
const KEY_REFRESH_MS = 10_000;

type DonationHandler = (donation: Donation) => void;
type ChatHandler = (message: ChatMessage) => void;

/**
 * Kick pushes all events for the ChatSwarm app to one webhook URL. This class
 * verifies each delivery and hands Kicks gifts and chat messages to whoever
 * listens for the channel they belong to.
 *
 * Every delivery is signed with Kick's RSA key. Unsigned or wrongly signed
 * requests are rejected, so nobody can fake a gift to sneak in a prompt.
 */
export class KickWebhooks {
  private readonly donationHandlers = new Map<number, DonationHandler>();
  private readonly chatHandlers = new Map<number, ChatHandler>();
  private publicKey: { pem: Promise<string>; askedAt: number; suspect: boolean } | undefined;

  constructor(private readonly log?: FastifyBaseLogger) {}

  /** Returns the HTTP status to answer with. */
  async handle(headers: IncomingHttpHeaders, rawBody: string): Promise<number> {
    const messageId = header(headers, "kick-event-message-id");
    const timestamp = header(headers, "kick-event-message-timestamp");
    const signature = header(headers, "kick-event-signature");
    if (!messageId || !timestamp || !signature) return 400;

    const signed = `${messageId}.${timestamp}.${rawBody}`;
    const valid = createVerify("RSA-SHA256")
      .update(signed)
      .verify(await this.key(), signature, "base64");
    if (!valid) {
      // Kick may have rotated its key; fetch it again soon.
      if (this.publicKey) this.publicKey.suspect = true;
      this.log?.warn("Kick webhook with a wrong signature");
      return 401;
    }

    const type = header(headers, "kick-event-type");
    if (type === "chat.message.sent") {
      const event = JSON.parse(rawBody) as ChatMessageSent;
      const badges = event.sender.identity?.badges ?? [];
      // Kick gives the streamer no badge in their own chat, so compare IDs.
      const isModerator =
        event.sender.user_id === event.broadcaster.user_id || badges.some((badge) => badge.type === "moderator");
      const handler = this.chatHandlers.get(event.broadcaster.user_id);
      // Commands only, so chat itself stays out of the logs.
      if (event.content.startsWith("!")) {
        this.log?.info(
          {
            channel: event.broadcaster.user_id,
            sender: event.sender.user_id,
            badges: badges.map((b) => b.type),
            isModerator,
            listening: Boolean(handler),
          },
          "Kick chat command",
        );
      }
      handler?.({
        user: event.sender.username,
        sender: { id: String(event.sender.user_id), login: event.sender.username },
        isModerator,
        text: event.content,
      });
    }
    if (type === "kicks.gifted") {
      const event = JSON.parse(rawBody) as KicksGifted;
      this.donationHandlers.get(event.broadcaster.user_id)?.({
        id: messageId,
        source: "kick_kicks",
        viewer: event.sender.username,
        money: { amount: event.gift.amount, currency: "KICKS" },
        message: event.gift.message ?? "",
        receivedAt: new Date(),
      });
    }
    return 200;
  }

  listen(broadcasterUserId: number, handler: DonationHandler): () => void {
    return register(this.donationHandlers, broadcasterUserId, handler);
  }

  listenToChat(broadcasterUserId: number, handler: ChatHandler): () => void {
    return register(this.chatHandlers, broadcasterUserId, handler);
  }

  /** Kick's key, asked for again when it stopped fitting. If Kick does not answer, the last one stays in use. */
  private key(): Promise<string> {
    const last = this.publicKey;
    if (last && !(last.suspect && Date.now() - last.askedAt >= KEY_REFRESH_MS)) return last.pem;

    const current = { pem: fetchPublicKey(), askedAt: Date.now(), suspect: false };
    current.pem = current.pem.catch((error: unknown) => {
      current.suspect = true;
      if (last) return last.pem;
      throw error;
    });
    this.publicKey = current;
    return current.pem;
  }
}

/**
 * Kicks gifts for one channel. Subscribes the channel to kicks.gifted, and to
 * chat messages for the chat bot, with the streamer's token. Deliveries arrive
 * through KickWebhooks.
 */
export function kickConnector(webhooks: KickWebhooks, broadcasterUserId: number, getToken: () => Promise<string>): Connector {
  let stopListening: (() => void) | undefined;

  return {
    name: "kick",
    label: "Kick Kicks",

    async start(onDonation) {
      stopListening = webhooks.listen(broadcasterUserId, onDonation);
      const response = await fetch(`${API}/events/subscriptions`, {
        method: "POST",
        headers: { authorization: `Bearer ${await getToken()}`, "content-type": "application/json" },
        body: JSON.stringify({
          broadcaster_user_id: broadcasterUserId,
          events: [
            { name: "kicks.gifted", version: 1 },
            { name: "chat.message.sent", version: 1 },
          ],
          method: "webhook",
        }),
      });
      if (!response.ok) throw new Error(`Kick subscription failed: HTTP ${response.status}`);
    },

    async stop() {
      stopListening?.();
    },
  };
}

async function fetchPublicKey(): Promise<string> {
  const response = await fetch(`${API}/public-key`);
  if (!response.ok) throw new Error(`Could not get Kick's public key: HTTP ${response.status}`);
  const body = await response.text();
  try {
    return (JSON.parse(body) as { data: { public_key: string } }).data.public_key;
  } catch {
    if (body.includes("BEGIN PUBLIC KEY")) return body;
    throw new Error("Could not read Kick's public key");
  }
}

function register<T>(handlers: Map<number, T>, key: number, handler: T): () => void {
  handlers.set(key, handler);
  return () => {
    if (handlers.get(key) === handler) handlers.delete(key);
  };
}

function header(headers: IncomingHttpHeaders, name: string): string | undefined {
  const value = headers[name];
  return Array.isArray(value) ? value[0] : value;
}

interface ChatMessageSent {
  broadcaster: { user_id: number };
  sender: { user_id: number; username: string; identity?: { badges?: { type: string }[] } };
  content: string;
}

interface KicksGifted {
  broadcaster: { user_id: number };
  sender: { username: string };
  gift: { amount: number; message?: string };
}
