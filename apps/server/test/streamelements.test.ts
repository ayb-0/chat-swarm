import { afterEach, describe, expect, it, vi } from "vitest";
import type { Donation } from "@chatswarm/core";
import { streamElementsConnector } from "../src/connectors/streamelements.js";
import { createLogger } from "../src/http/app.js";

/** Stands in for the Astro socket so tests can play server messages. */
class FakeSocket extends EventTarget {
  static last: FakeSocket;
  readonly sent: string[] = [];
  constructor(readonly url: string) {
    super();
    FakeSocket.last = this;
  }
  send(data: string) {
    this.sent.push(data);
  }
  close() {}
  receive(data: unknown) {
    this.dispatchEvent(Object.assign(new Event("message"), { data: JSON.stringify(data) }));
  }
}

afterEach(() => vi.unstubAllGlobals());

describe("StreamElements connector", () => {
  it("turns real tips into donations and emulated tips into test prompts", async () => {
    vi.stubGlobal("WebSocket", FakeSocket);
    process.env.LOG_LEVEL = "silent";
    const donations: Donation[] = [];
    const connector = streamElementsConnector(async () => ({ token: "jwt-token", type: "jwt" }), createLogger());
    await connector.start(
      (donation) => donations.push(donation),
      () => {},
    );

    const socket = FakeSocket.last;
    socket.dispatchEvent(new Event("open"));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(socket.sent.map((s) => JSON.parse(s).data.topic)).toEqual(["channel.tips", "channel.activities"]);

    // Payloads as recorded from StreamElements, trimmed.
    socket.receive({
      type: "message",
      topic: "channel.tips",
      data: { _id: "t1", donation: { user: { username: "thomas" }, amount: 15, currency: "eur", message: "!swarm lava" } },
    });
    socket.receive({
      type: "message",
      topic: "channel.activities",
      data: {
        _id: "a1",
        type: "tip",
        isMock: true,
        data: { username: "ainslie", displayName: "Ainslie", amount: 12, message: "!swarm make the floor lava" },
      },
    });
    // The real tip again as an activity: already handled through channel.tips.
    socket.receive({
      type: "message",
      topic: "channel.activities",
      data: { _id: "t1", type: "tip", data: { username: "thomas" } },
    });

    expect(donations).toEqual([
      expect.objectContaining({ id: "t1", source: "streamelements", money: { amount: 15, currency: "EUR" } }),
      expect.objectContaining({
        id: "a1",
        source: "test",
        viewer: "Ainslie",
        money: { amount: 0, currency: "TEST" },
        message: "!swarm make the floor lava",
      }),
    ]);
    await connector.stop();
  });

  it("skips messages it cannot read instead of crashing", async () => {
    vi.stubGlobal("WebSocket", FakeSocket);
    process.env.LOG_LEVEL = "silent";
    const donations: Donation[] = [];
    const connector = streamElementsConnector(async () => ({ token: "jwt-token", type: "jwt" }), createLogger());
    await connector.start(
      (donation) => donations.push(donation),
      () => {},
    );
    const socket = FakeSocket.last;
    const crashes: unknown[] = [];
    const onCrash = (error: unknown) => crashes.push(error);
    process.on("uncaughtException", onCrash);

    socket.dispatchEvent(Object.assign(new Event("message"), { data: "not json" }));
    // A tip without a user, a shape StreamElements has never promised not to send.
    socket.receive({ type: "message", topic: "channel.tips", data: { _id: "t2", donation: { amount: 5 } } });
    socket.receive({
      type: "message",
      topic: "channel.tips",
      data: { _id: "t3", donation: { user: { username: "ok" }, amount: 5, currency: "usd", message: "!swarm hi" } },
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    process.off("uncaughtException", onCrash);

    expect(crashes).toEqual([]);
    expect(donations.map((d) => d.id)).toEqual(["t3"]);
    await connector.stop();
  });
});
