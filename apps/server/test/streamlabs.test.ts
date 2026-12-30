import { afterEach, describe, expect, it, vi } from "vitest";
import type { Donation } from "@chatswarm/core";
import { streamlabsConnector } from "../src/connectors/streamlabs.js";
import { createLogger } from "../src/http/app.js";

process.env.LOG_LEVEL = "silent";

/** Stands in for the Streamlabs socket so tests can play server messages. */
class FakeSocket extends EventTarget {
  static last: FakeSocket;
  readonly sent: string[] = [];
  readonly url: string;
  constructor(url: string | URL) {
    super();
    this.url = String(url);
    FakeSocket.last = this;
  }
  send(data: string) {
    this.sent.push(data);
  }
  close() {
    this.dispatchEvent(new Event("close"));
  }
  receive(data: string) {
    this.dispatchEvent(Object.assign(new Event("message"), { data }));
  }
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("Streamlabs connector", () => {
  it("turns Streamlabs tips into donations and ignores relayed Twitch events", async () => {
    vi.stubGlobal("WebSocket", FakeSocket);
    const donations: Donation[] = [];
    const connector = streamlabsConnector("socket-token", createLogger());
    await connector.start(
      (donation) => donations.push(donation),
      () => {},
    );

    const socket = FakeSocket.last;
    expect(socket.url).toContain("token=socket-token");
    socket.receive('0{"pingInterval":25000}');
    socket.receive("40");
    socket.receive(
      `42${JSON.stringify(["event", { type: "donation", message: [{ _id: "t1", name: "ThomasX72", amount: "15.00", currency: "usd", message: "!swarm lava" }] }])}`,
    );
    socket.receive(`42${JSON.stringify(["event", { type: "bits", for: "twitch_account", message: [] }])}`);

    expect(donations).toEqual([
      expect.objectContaining({ id: "t1", viewer: "ThomasX72", money: { amount: 15, currency: "USD" }, message: "!swarm lava" }),
    ]);
    await connector.stop();
  });

  it("says so when Streamlabs refuses the token, and recovers when a retry is accepted", async () => {
    vi.stubGlobal("WebSocket", FakeSocket);
    vi.useFakeTimers();
    const statuses: string[] = [];
    const connector = streamlabsConnector("wrong-token", createLogger());
    await connector.start(
      () => {},
      (state) => statuses.push(state),
    );
    const refusedSocket = FakeSocket.last;
    refusedSocket.receive('0{"pingInterval":25000}');
    refusedSocket.receive('44"Authentication error"');
    expect(statuses).toEqual(["error"]);

    await vi.advanceTimersByTimeAsync(1000);
    expect(FakeSocket.last).not.toBe(refusedSocket);
    FakeSocket.last.receive("40");
    expect(statuses).toEqual(["error", "ok"]);
    await connector.stop();
  });

  it("skips packets it cannot read instead of crashing", async () => {
    vi.stubGlobal("WebSocket", FakeSocket);
    const donations: Donation[] = [];
    const connector = streamlabsConnector("socket-token", createLogger());
    await connector.start(
      (donation) => donations.push(donation),
      () => {},
    );
    const socket = FakeSocket.last;
    const crashes: unknown[] = [];
    const onCrash = (error: unknown) => crashes.push(error);
    process.on("uncaughtException", onCrash);

    socket.receive("42not json");
    socket.receive(`42${JSON.stringify(["event", { type: "donation", message: [{ _id: "t1", name: "x", amount: 5 }] }])}`);
    socket.receive(
      `42${JSON.stringify(["event", { type: "donation", message: [{ _id: "t2", name: "y", amount: "5", currency: "usd", message: "!swarm hi" }] }])}`,
    );
    await new Promise((resolve) => setTimeout(resolve, 0));
    process.off("uncaughtException", onCrash);

    expect(crashes).toEqual([]);
    expect(donations.map((d) => d.id)).toEqual(["t2"]);
    await connector.stop();
  });
});
