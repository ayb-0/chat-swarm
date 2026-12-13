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
  private lastExplained = 0;
  private unsubscribe: (() => void) | undefined;

  constructor(
    private readonly queue: PromptQueue,
    private readonly channels: ChatChannel[],
    private readonly keyword: string,
  ) {}

  async start(): Promise<void> {
    await Promise.all(this.channels.map((channel) => channel.connect((message) => this.handle(message))));
    this.unsubscribe = this.queue.onChange((change) => {
      if (change.type === "paused") return this.say(change.paused ? "Swarm paused." : "Swarm is back.");
      const announcement = announce(change.prompt, this.keyword);
      if (announcement) this.say(announcement);
    });
  }

  async stop(): Promise<void> {
    this.unsubscribe?.();
    await Promise.all(this.channels.map((channel) => channel.disconnect()));
  }

  private handle({ user, isModerator, text }: ChatMessage): void {
    const [command, argument] = text.trim().toLowerCase().split(/\s+/);

    if (command === this.keyword.toLowerCase()) return this.explain();
    if (!isModerator) return;

    const by = { kind: "moderator", name: user } as const;
    switch (command) {
      case "!approve":
      case "!skip":
      case "!undo": {
        // Answer typos out loud; a silent no-op makes mods think it worked.
        const number = Number(argument?.replace("#", ""));
        const prompt = this.queue.findByNumber(number);
        if (!prompt) return this.say(argument ? `No prompt #${argument.replace("#", "")}.` : `Add a number, like ${command} 3.`);
        if (command === "!approve") this.queue.approve(prompt.id, by);
        if (command === "!skip") this.queue.skip(prompt.id, by);
        if (command === "!undo") this.queue.undo(prompt.id, by);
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

  private explain(): void {
    if (Date.now() - this.lastExplained < EXPLAIN_COOLDOWN_MS) return;
    this.lastExplained = Date.now();
    this.say(
      `Donate, cheer or Super Chat with "${this.keyword} your idea" and the AI might build it live. Ideas are not guaranteed.`,
    );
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
function announce(prompt: Prompt, keyword: string): string | undefined {
  const { number, text } = prompt;
  const viewer = `@${prompt.donation.viewer}`;
  const change = prompt.history.at(-1)!;

  switch (prompt.status) {
    case "pending": {
      const warning = prompt.safety.level === "warn" ? ` ⚠ ${prompt.safety.reason}.` : "";
      return `#${number} from ${viewer}: "${short(text)}"${warning} Mods: !approve ${number} or !skip ${number}`;
    }
    case "approved":
      return `#${number} approved and queued for the swarm.`;
    case "building":
      return `The swarm is building #${number} from ${viewer}.`;
    case "done":
      return prompt.history.at(-2)?.status === "undoing"
        ? `Could not undo #${number}. It stays in the game.`
        : `#${number} is in the game. GG ${viewer}!`;
    case "failed":
      return `The swarm could not build #${number}. Sorry ${viewer}!`;
    case "skipped":
      return change.by.kind === "system" && prompt.safety.level === "block"
        ? `${viewer} your ${keyword} idea was blocked by the safety check. Thanks for the support!`
        : `${viewer} #${number} was skipped. Thanks for the support!`;
    case "undone":
      return `#${number} was taken back out of the game.`;
    default:
      return undefined;
  }
}

function short(text: string): string {
  return text.length > 120 ? `${text.slice(0, 117)}...` : text;
}
