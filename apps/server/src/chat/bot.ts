import type { Prompt } from "@chatswarm/core";
import type { PromptQueue } from "../queue.js";
import type { ChatChannel, ChatMessage } from "./channel.js";

/** How often the bot explains !swarm when a viewer types it in chat. */
const EXPLAIN_COOLDOWN_MS = 60_000;

/**
 * The ChatSwarm bot. It tells chat what happens to each prompt and lets
 * moderators control the queue without leaving chat:
 *
 *   !approve 12   !skip 12   !undo 12   !pause   !resume
 *
 * It works the same on every platform; each ChatChannel hides the details.
 */
export class ChatBot {
  /** When each chat last heard what !swarm is, so a spam of !swarm gets one answer a minute. */
  private readonly lastExplained = new Map<ChatChannel, number>();
  private unsubscribe: (() => void) | undefined;

  constructor(
    private readonly queue: PromptQueue,
    private readonly channels: ChatChannel[],
    /** Read on every use, so a new keyword applies without reconnecting chat. */
    private readonly keyword: () => string,
    /**
     * The streamer's public ChatSwarm page per platform, keyed like each channel's name,
     * shared when someone asks what !swarm is.
     */
    private readonly pageUrls: Partial<Record<string, string>> = {},
    /** Asked on every announcement, so chat is never promised a build nobody is there to do. */
    private readonly agentConnected: () => boolean = () => true,
  ) {}

  async start(): Promise<void> {
    await Promise.all(this.channels.map((channel) => channel.connect((message) => this.handle(message, channel))));
    this.unsubscribe = this.queue.onChange((change) => {
      if (change.type === "paused") return this.say(change.paused ? "Swarm paused." : "Swarm is back.");
      const announcement = announce(change.prompt, this.keyword(), this.queue.position(change.prompt.id), this.agentConnected());
      if (announcement) this.say(announcement);
    });
  }

  async stop(): Promise<void> {
    this.unsubscribe?.();
    await Promise.all(this.channels.map((channel) => channel.disconnect()));
  }

  /** Answers go only to the chat they came from; queue announcements go to every chat. */
  private handle({ user, isModerator, text }: ChatMessage, channel: ChatChannel): void {
    const [command, argument] = text.trim().toLowerCase().split(/\s+/);
    const reply = (answer: string) => void channel.say(answer).catch(() => {});

    if (command === this.keyword().toLowerCase()) return this.explain(channel);
    if (!isModerator) return;

    const by = { kind: "moderator", name: user } as const;
    switch (command) {
      case "!approve":
      case "!skip":
      case "!undo": {
        // Answer typos out loud; a silent no-op makes mods think it worked.
        const number = Number(argument?.replace("#", ""));
        const prompt = this.queue.findByNumber(number);
        if (!prompt) return reply(argument ? `No prompt #${argument.replace("#", "")}.` : `Add a number, like ${command} 3.`);
        if (command === "!approve" && this.queue.approve(prompt.id, by) === "queue_full") {
          reply(
            `The queue is full: ${this.queue.waiting()} ideas are waiting for the AI. Approve #${prompt.number} once one is built.`,
          );
        }
        if (command === "!skip") this.queue.skip(prompt.id, by);
        if (command === "!undo") this.queue.undo(prompt.id, by);
        break;
      }
      case "!swarmblock": {
        const prompt = this.queue.findByNumber(Number(argument?.replace("#", "")));
        if (!prompt) return reply("Add the idea's number, like !swarmblock 3.");
        void this.queue.blockViewer(prompt.donation.viewer, by).then(
          () => reply(`${prompt.donation.viewer}'s ideas are ignored from now on.`),
          () => reply("Could not block that viewer. Try again from the queue."),
        );
        break;
      }
      case "!pause":
        this.queue.setPaused(true);
        break;
      case "!resume":
        this.queue.setPaused(false);
        break;
    }
  }

  private explain(channel: ChatChannel): void {
    if (Date.now() - (this.lastExplained.get(channel) ?? 0) < EXPLAIN_COOLDOWN_MS) return;
    this.lastExplained.set(channel, Date.now());
    const url = this.pageUrls[channel.name];
    const page = url ? ` What's building: ${url}` : "";
    void channel
      .say(
        `Donate, cheer or Super Chat with "${this.keyword()} your idea" and the AI might build it live. Ideas are not guaranteed.${page}`,
      )
      .catch(() => {});
  }

  private say(text: string): void {
    for (const channel of this.channels) {
      channel.say(text).catch(() => {
        // A missed chat message is not worth crashing over.
      });
    }
  }
}

/** What chat should hear about the latest change to a prompt, if anything. */
function announce(prompt: Prompt, keyword: string, position: number | undefined, agentConnected: boolean): string | undefined {
  const { number, text } = prompt;
  const viewer = `@${prompt.donation.viewer}`;
  const change = prompt.history.at(-1)!;

  switch (prompt.status) {
    case "pending": {
      // Never repeat an idea before a moderator read it: trolls would make the bot say anything.
      const warning = prompt.safety.level === "warn" ? " (flagged)" : "";
      return `New idea #${number} from ${viewer}${warning}. Mods: read it in the queue, then !approve ${number} or !skip ${number}`;
    }
    case "approved":
      // Sent again after a lost delivery: chat already heard about it.
      if (prompt.history.at(-2)?.status === "delivered") return undefined;
      if (!agentConnected) return `#${number} approved: "${short(text)}". It waits until the streamer's AI is connected.`;
      return position === 1 || position === undefined
        ? `#${number} approved: "${short(text)}". The swarm builds it next.`
        : `#${number} approved: "${short(text)}". ${capitalize(ordinal(position))} in line.`;
    case "building":
      return `The swarm is building #${number} from ${viewer}.`;
    case "done":
      return prompt.history.at(-2)?.status === "undoing"
        ? `Could not undo #${number}. It stays in.`
        : `#${number} is built. GG ${viewer}!`;
    case "failed":
      return `The swarm could not build #${number}. Sorry ${viewer}!`;
    case "skipped":
      return change.by.kind === "system" && prompt.safety.level === "block"
        ? `${viewer} your ${keyword} idea was blocked by the safety check. Thanks for the support!`
        : `${viewer} #${number} was skipped. Thanks for the support!`;
    case "undo_requested":
      // With an AI there the undo follows within moments, and that gets its own message.
      return agentConnected ? undefined : `#${number} gets taken out once the streamer's AI is connected.`;
    case "undone":
      return `#${number} was taken back out.`;
    default:
      return undefined;
  }
}

function ordinal(n: number): string {
  const suffix = n % 100 >= 11 && n % 100 <= 13 ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th");
  return `${n}${suffix}`;
}

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function short(text: string): string {
  return text.length > 120 ? `${text.slice(0, 117)}...` : text;
}
