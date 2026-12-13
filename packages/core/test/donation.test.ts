import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, extractPrompt, type Donation } from "../src/index.js";

function donation(message: string, amount = 10, currency = "USD"): Donation {
  return {
    id: "d1",
    source: "streamlabs",
    viewer: "ThomasX72",
    money: { amount, currency },
    message,
    receivedAt: new Date(),
  };
}

describe("extractPrompt", () => {
  it("returns the text after the keyword", () => {
    expect(extractPrompt(donation("!swarm make the floor lava"), DEFAULT_RULES)).toBe("make the floor lava");
  });

  it("ignores case of the keyword", () => {
    expect(extractPrompt(donation("!SWARM add cars"), DEFAULT_RULES)).toBe("add cars");
  });

  it("treats messages without the keyword as normal donations", () => {
    expect(extractPrompt(donation("love the stream"), DEFAULT_RULES)).toBeNull();
    expect(extractPrompt(donation("nice !swarm later"), DEFAULT_RULES)).toBeNull();
  });

  it("treats an empty prompt as a normal donation", () => {
    expect(extractPrompt(donation("!swarm   "), DEFAULT_RULES)).toBeNull();
  });

  it("treats donations below the minimum as normal donations", () => {
    expect(extractPrompt(donation("!swarm add cars", 2), DEFAULT_RULES)).toBeNull();
    expect(extractPrompt(donation("!swarm add cars", 100, "BITS"), DEFAULT_RULES)).toBeNull();
  });

  it("has no minimum for currencies without one", () => {
    expect(extractPrompt(donation("!swarm add cars", 1, "JPY"), DEFAULT_RULES)).toBe("add cars");
  });

  it("skips leading cheermotes and removes CheerN inside the prompt", () => {
    const cheer = donation("Cheer500 Kappa100 !swarm add an mp5 Cheer100", 600, "BITS");
    expect(extractPrompt(cheer, DEFAULT_RULES)).toBe("add an mp5");
  });

  it("cuts prompts that are too long", () => {
    const text = extractPrompt(donation(`!swarm ${"a".repeat(500)}`), DEFAULT_RULES);
    expect(text).toHaveLength(DEFAULT_RULES.maxLength);
  });
});

describe("summarize", () => {
  it("counts real prompts and leaves test prompts out", async () => {
    const { summarize } = await import("../src/index.js");
    const prompt = (
      viewer: string,
      amount: number,
      status: "done" | "skipped",
      source: "streamlabs" | "test" = "streamlabs",
    ) => ({
      id: viewer + amount,
      number: 1,
      donation: { id: "x", source, viewer, money: { amount, currency: "USD" }, message: "", receivedAt: new Date() },
      text: "idea",
      safety: { level: "ok" as const },
      status,
      history: [{ status, by: { kind: "system" as const }, at: new Date() }],
    });

    const stats = summarize([
      prompt("Thomas", 10, "done"),
      prompt("Thomas", 5, "skipped"),
      prompt("Ana", 20, "done"),
      prompt("Test", 0, "done", "test"),
    ]);
    expect(stats).toMatchObject({ prompts: 3, built: 2, skipped: 1, money: [{ currency: "USD", amount: 35 }] });
    expect(stats.topViewers[0]).toEqual({ viewer: "Thomas", prompts: 2 });
  });
});
