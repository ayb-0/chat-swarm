import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, type Donation } from "@chatswarm/core";
import { ChatBot } from "../src/chat/bot.js";
import type { ChatChannel, ChatMessage } from "../src/chat/channel.js";
import { memoryPromptStore } from "../src/prompt-store.js";
import { PromptQueue } from "../src/queue.js";

/** A chat that records what the bot says and lets tests type messages. */
function fakeChat(name = "fake") {
  const said: string[] = [];
  let deliver: (message: ChatMessage) => void = () => {};
  const channel: ChatChannel = {
    name,
    async connect(onMessage) {
      deliver = onMessage;
    },
    async say(text) {
      said.push(text);
    },
    async disconnect() {},
  };
  const type = (message: Omit<ChatMessage, "sender">) =>
    deliver({ ...message, sender: { id: message.user, login: message.user } });
  return { channel, said, type };
}

let count = 0;
function donation(message: string): Donation {
  return {
    id: String(++count),
    source: "streamlabs",
    viewer: "ThomasX72",
    money: { amount: 10, currency: "USD" },
    message,
    receivedAt: new Date(),
  };
}

async function setup(agentConnected?: () => boolean) {
  const queue = await PromptQueue.open({
    store: memoryPromptStore(),
    safety: async () => ({ level: "ok" }),
    settings: () => ({ rules: DEFAULT_RULES, autoApprove: false, queueLimit: 5 }),
  });
  const chat = fakeChat();
  await new ChatBot(queue, [chat.channel], () => "!swarm", {}, agentConnected).start();
  return { queue, chat };
}

describe("ChatBot", () => {
  it("answers in the chat that asked, with that platform's page, and announces ideas everywhere", async () => {
    const queue = await PromptQueue.open({
      store: memoryPromptStore(),
      safety: async () => ({ level: "ok" }),
      settings: () => ({ rules: DEFAULT_RULES, autoApprove: false, queueLimit: 5 }),
    });
    const twitch = fakeChat("twitch");
    const kick = fakeChat("kick");
    const pages = { twitch: "https://chatswarm.app/twitch/me", kick: "https://chatswarm.app/kick/me" };
    await new ChatBot(queue, [twitch.channel, kick.channel], () => "!swarm", pages).start();

    kick.type({ user: "viewer", isModerator: false, text: "!swarm" });
    await Promise.resolve();
    expect(kick.said.at(-1)).toContain(pages.kick);
    expect(twitch.said).toEqual([]);

    twitch.type({ user: "mod", isModerator: true, text: "!approve 99" });
    expect(twitch.said.at(-1)).toBe("No prompt #99.");
    expect(kick.said).toHaveLength(1);

    await queue.receive(donation("!swarm make the floor lava"));
    expect(twitch.said.at(-1)).toContain("New idea #1");
    expect(kick.said.at(-1)).toContain("New idea #1");
  });

  it("announces new ideas without repeating them until a moderator approves", async () => {
    const { queue, chat } = await setup();
    await queue.receive(donation("!swarm make the floor lava"));
    expect(chat.said.at(-1)).toContain("#1 from @ThomasX72");
    expect(chat.said.at(-1)).toContain("!approve 1");
    expect(chat.said.join(" ")).not.toContain("lava");
    chat.type({ user: "mod", isModerator: true, text: "!approve 1" });
    expect(chat.said.at(-1)).toContain('"make the floor lava"');
  });

  it("lets moderators block a viewer from chat", async () => {
    const { queue, chat } = await setup();
    await queue.receive(donation("!swarm something rude"));
    chat.type({ user: "mod", isModerator: true, text: "!swarmblock 1" });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(queue.findByNumber(1)?.status).toBe("skipped");
    expect(await queue.receive(donation("!swarm again"))).toBeNull();
  });

  it("lets moderators approve from chat", async () => {
    const { queue, chat } = await setup();
    const prompt = await queue.receive(donation("!swarm lava"));
    chat.type({ user: "mod", isModerator: true, text: "!approve 1" });
    expect(queue.get(prompt!.id)?.status).toBe("approved");
  });

  it("answers moderator typos instead of staying silent", async () => {
    const { queue, chat } = await setup();
    await queue.receive(donation("!swarm lava"));
    chat.type({ user: "mod", isModerator: true, text: "!approve 33" });
    expect(chat.said.at(-1)).toBe("No prompt #33.");
    chat.type({ user: "mod", isModerator: true, text: "!skip" });
    expect(chat.said.at(-1)).toBe("Add a number, like !skip 3.");
  });

  it("tells chat the place in line and when the queue is full", async () => {
    const { queue, chat } = await setup();
    for (let i = 1; i <= 6; i++) await queue.receive(donation(`!swarm idea ${i}`));
    chat.type({ user: "mod", isModerator: true, text: "!approve 1" });
    expect(chat.said.at(-1)).toBe('#1 approved: "idea 1". The swarm builds it next.');
    chat.type({ user: "mod", isModerator: true, text: "!approve 2" });
    expect(chat.said.at(-1)).toBe('#2 approved: "idea 2". 2nd in line.');
    for (const n of [3, 4, 5]) chat.type({ user: "mod", isModerator: true, text: `!approve ${n}` });
    chat.type({ user: "mod", isModerator: true, text: "!approve 6" });
    expect(chat.said.at(-1)).toBe("The queue is full: 5 ideas are waiting for the AI. Approve #6 once one is built.");
  });

  it("says an idea or undo waits while the AI is not connected, and not a word about waiting once it is", async () => {
    let connected = false;
    const { queue, chat } = await setup(() => connected);
    const waiting = (await queue.receive(donation("!swarm lava")))!;
    chat.type({ user: "mod", isModerator: true, text: "!approve 1" });
    expect(chat.said.at(-1)).toBe('#1 approved: "lava". It waits until the streamer\'s AI is connected.');

    await queue.takeNext(0);
    queue.report(waiting.id, "done");
    chat.type({ user: "mod", isModerator: true, text: "!undo 1" });
    expect(chat.said.at(-1)).toBe("#1 gets taken out once the streamer's AI is connected.");

    connected = true;
    await queue.receive(donation("!swarm frogs"));
    chat.type({ user: "mod", isModerator: true, text: "!approve 2" });
    expect(chat.said.at(-1)).toBe('#2 approved: "frogs". The swarm builds it next.');
  });

  it("ignores moderator commands from viewers", async () => {
    const { queue, chat } = await setup();
    const prompt = await queue.receive(donation("!swarm lava"));
    chat.type({ user: "viewer", isModerator: false, text: "!approve 1" });
    expect(queue.get(prompt!.id)?.status).toBe("pending");
  });

  it("explains !swarm to viewers, at most once a minute", async () => {
    const { chat } = await setup();
    chat.type({ user: "viewer", isModerator: false, text: "!swarm" });
    chat.type({ user: "viewer2", isModerator: false, text: "!swarm" });
    expect(chat.said.filter((line) => line.includes("Donate, cheer or Super Chat"))).toHaveLength(1);
  });

  it("pauses and resumes from chat", async () => {
    const { queue, chat } = await setup();
    chat.type({ user: "mod", isModerator: true, text: "!pause" });
    expect(queue.isPaused()).toBe(true);
    expect(chat.said.at(-1)).toBe("Swarm paused.");
    chat.type({ user: "mod", isModerator: true, text: "!resume" });
    expect(queue.isPaused()).toBe(false);
  });
});
