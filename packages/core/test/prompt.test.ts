import { describe, expect, it } from "vitest";
import { overlayIdea, type Prompt, type PromptStatus } from "../src/index.js";

function prompt(...statuses: PromptStatus[]): Prompt {
  return {
    id: "p1",
    number: 7,
    text: "make the floor lava",
    donation: {
      id: "d1",
      source: "streamlabs",
      viewer: "ThomasX72",
      money: { amount: 15, currency: "EUR" },
      message: "!swarm make the floor lava",
      receivedAt: new Date(),
    },
    safety: { level: "warn", reason: "Mentions files" },
    status: statuses.at(-1)!,
    history: statuses.map((status) => ({ status, by: { kind: "moderator", name: "a_mod" }, at: new Date() })),
  };
}

describe("overlayIdea", () => {
  it("hides ideas nobody approved", () => {
    expect(overlayIdea(prompt("pending"))).toBeUndefined();
    expect(overlayIdea(prompt("pending", "skipped"))).toBeUndefined();
  });

  it("shows approved ideas without safety notes, moderator names or the raw message", () => {
    expect(overlayIdea(prompt("pending", "approved"))).toEqual({
      id: "p1",
      number: 7,
      status: "approved",
      text: "make the floor lava",
      viewer: "ThomasX72",
      money: { amount: 15, currency: "EUR" },
      wasDelivered: false,
    });
  });

  it("marks ideas that come back after a lost delivery", () => {
    expect(overlayIdea(prompt("pending", "approved", "delivered", "approved"))).toMatchObject({ wasDelivered: true });
  });

  it("tells the overlay to drop an idea skipped after approval, and nothing more", () => {
    expect(overlayIdea(prompt("pending", "approved", "skipped"))).toEqual({ id: "p1", number: 7, status: "skipped" });
  });
});
