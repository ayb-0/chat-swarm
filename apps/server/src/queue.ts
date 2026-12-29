import { EventEmitter } from "node:events";
import { randomUUID } from "node:crypto";
import {
  canMove,
  cleanViewerName,
  extractPrompt,
  type Actor,
  type Donation,
  type Prompt,
  type PromptStatus,
  type SafetyVerdict,
  type SwarmRules,
} from "@chatswarm/core";
import type { PromptStore } from "./prompt-store.js";

/** Judges a viewer's idea. `game` is what the streamer says they are building, or empty. */
export type SafetyCheck = (text: string, game: string) => Promise<SafetyVerdict>;

export interface QueueOptions {
  store: PromptStore;
  safety: SafetyCheck;
  /** Read on every donation, so settings changes apply immediately. */
  settings: () => QueueSettings;
  /** Called when saving to the store fails. The queue keeps working from memory. */
  onError?: (error: unknown) => void;
}

export interface QueueSettings {
  /** What the streamer is building, or empty. Goes to the safety check and the AI, so ideas fit. */
  game: string;
  rules: SwarmRules;
  /** Approve prompts that pass the safety check without waiting for a moderator. */
  autoApprove: boolean;
  /** Most approved prompts waiting for the AI at once; more approvals are refused until one starts. */
  queueLimit: number;
}

/** "queue_full" means the approval was refused because `queueLimit` ideas are already waiting. */
export type ApproveResult = "approved" | "queue_full" | "unchanged";

/**
 * The AI reports "building" as soon as it gets an idea. If that never comes,
 * the delivery was lost (a restart, a dropped connection) and the idea is sent again.
 */
const DELIVERY_TIMEOUT_MS = 3 * 60_000;

/** Handed to the AI, which has not reported a result yet. */
const AT_THE_AI: PromptStatus[] = ["delivered", "building", "undoing"];

/** Prompts kept in memory. Older finished ones stay in the store only. */
const MEMORY_LIMIT = 300;

/** Work for the AI: build a new idea, or revert one that was built earlier. */
export interface AgentTask {
  kind: "build" | "undo";
  prompt: Prompt;
  /** What the streamer is building, or empty. */
  game: string;
}

export type QueueChange = { type: "prompt"; prompt: Prompt } | { type: "paused"; paused: boolean };

/**
 * Everything that happens to a viewer prompt goes through this class: turning
 * donations into prompts, the safety check, moderation, handing work to the AI,
 * undo, and pausing. Callers never deal with status rules or duplicate donations.
 *
 * Works from an in-memory copy for speed and writes every change through to
 * the store, so a restart picks up where it left off.
 */
export class PromptQueue {
  private readonly prompts = new Map<string, Prompt>();
  private readonly changes = new EventEmitter();
  /** Saves of the same thing (a prompt, or "paused") are chained so an older state never overwrites a newer one. */
  private readonly saving = new Map<string, Promise<void>>();

  private constructor(
    private readonly options: QueueOptions,
    private nextNumber: number,
    private readonly blocked: Set<string>,
    private paused: boolean,
  ) {
    this.changes.setMaxListeners(0);
  }

  static async open(options: QueueOptions): Promise<PromptQueue> {
    const blocked = new Set(await options.store.blockedViewers());
    const queue = new PromptQueue(options, (await options.store.lastNumber()) + 1, blocked, await options.store.isPaused());
    for (const prompt of await options.store.loadRecent(MEMORY_LIMIT)) queue.prompts.set(prompt.id, prompt);
    return queue;
  }

  /**
   * Turns a donation into a prompt if it has the keyword and meets the minimum.
   * Returns null for normal donations, donations already seen, and donations
   * from blocked viewers (they stay normal donations; nobody sees the idea).
   * The viewer's name is cleaned here, so nothing downstream sees the raw one.
   */
  async receive(received: Donation): Promise<Prompt | null> {
    const settings = this.options.settings();
    const text = extractPrompt(received, settings.rules);
    if (!text) return null;
    if (!(await this.options.store.markSeen(`${received.source}:${received.id}`))) return null;
    const donation = { ...received, viewer: cleanViewerName(received.viewer) };
    if (this.blocked.has(donation.viewer.toLowerCase())) return null;

    const safety: SafetyVerdict = await this.options.safety(text, settings.game);
    const prompt: Prompt = {
      id: randomUUID(),
      number: this.nextNumber++,
      donation,
      text,
      safety,
      status: "pending",
      history: [{ status: "pending", by: { kind: "system" }, at: new Date() }],
    };
    this.prompts.set(prompt.id, prompt);
    this.forgetOldest();
    this.changed(prompt);

    if (safety.level === "block") {
      this.move(prompt, "skipped", { kind: "system" }, safety.reason);
    } else if (safety.level === "ok" && safety.reviewedByAi && settings.autoApprove) {
      // Built-in rules alone do not catch slurs or NSFW ideas, so only an AI-reviewed idea goes on stream unseen.
      // When the queue is full it simply stays pending for a moderator.
      this.approve(prompt.id, { kind: "system" });
    }
    return prompt;
  }

  approve(id: string, by: Actor): ApproveResult {
    const prompt = this.prompts.get(id);
    if (!prompt || !canMove(prompt.status, "approved")) return "unchanged";
    if (this.withStatus("approved").length >= this.options.settings().queueLimit) return "queue_full";
    this.move(prompt, "approved", by);
    return "approved";
  }

  /** Place in line (1 = next for the AI) of an approved prompt, or undefined if it is not waiting. */
  position(id: string): number | undefined {
    const index = this.withStatus("approved").findIndex((prompt) => prompt.id === id);
    return index === -1 ? undefined : index + 1;
  }

  /** Approved prompts waiting for the AI. */
  waiting(): number {
    return this.withStatus("approved").length;
  }

  skip(id: string, by: Actor, note?: string): Prompt | undefined {
    return this.moveById(id, "skipped", by, note);
  }

  /**
   * Ignores every future idea from this viewer and skips their ideas that are
   * still waiting for moderators.
   */
  async blockViewer(viewer: string, by: Actor): Promise<void> {
    const name = viewer.toLowerCase();
    this.blocked.add(name);
    for (const prompt of this.withStatus("pending")) {
      if (prompt.donation.viewer.toLowerCase() === name) this.move(prompt, "skipped", by, "Viewer blocked");
    }
    await this.options.store.setBlocked(name, true);
  }

  async unblockViewer(viewer: string): Promise<void> {
    this.blocked.delete(viewer.toLowerCase());
    await this.options.store.setBlocked(viewer.toLowerCase(), false);
  }

  blockedViewers(): string[] {
    return [...this.blocked].sort();
  }

  /**
   * For a moderator when the AI crashed or gave up without reporting. A build
   * becomes "failed"; an undo goes back to "done", so it can be asked again.
   */
  markFailed(id: string, by: Actor): Prompt | undefined {
    const prompt = this.prompts.get(id);
    if (!prompt || !AT_THE_AI.includes(prompt.status)) return undefined;
    return this.move(prompt, prompt.status === "undoing" ? "done" : "failed", by, "Marked as failed by a moderator");
  }

  /** What the AI has right now, or undefined when it is free. */
  inProgress(): Prompt | undefined {
    return [...this.prompts.values()].find((prompt) => AT_THE_AI.includes(prompt.status));
  }

  /** Asks the AI to take a finished prompt back out of the game. */
  undo(id: string, by: Actor): Prompt | undefined {
    return this.moveById(id, "undo_requested", by);
  }

  /**
   * Progress reported by the AI. "failed" during an undo means the change is
   * still in the game, so the prompt goes back to "done".
   */
  report(id: string, status: "building" | "done" | "failed" | "undone", note?: string): Prompt | undefined {
    const prompt = this.prompts.get(id);
    if (!prompt) return undefined;
    const to = prompt.status === "undoing" && status === "failed" ? "done" : status;
    return this.move(prompt, to, { kind: "agent" }, note);
  }

  /** While paused, nothing new is handed to the AI, also after a restart. Prompts keep coming in. */
  setPaused(paused: boolean): void {
    if (this.paused === paused) return;
    this.paused = paused;
    this.save("paused", () => this.options.store.setPaused(paused));
    this.emit({ type: "paused", paused });
  }

  isPaused(): boolean {
    return this.paused;
  }

  /**
   * Emergency stop: pauses and skips everything not yet handed to the AI.
   * An AI that is building right now keeps going until the streamer stops it.
   */
  panic(by: Actor): void {
    this.setPaused(true);
    for (const prompt of this.prompts.values()) {
      if (prompt.status === "pending" || prompt.status === "approved") {
        this.move(prompt, "skipped", by, "Panic button");
      }
    }
  }

  /**
   * Hands the next piece of work to the AI, waiting up to `timeoutMs` for one.
   * Undo requests go first, then approved prompts, oldest first. Returns null
   * if nothing arrived in time, so callers can simply ask again.
   */
  async takeNext(timeoutMs: number, signal?: AbortSignal): Promise<AgentTask | null> {
    const deadline = Date.now() + timeoutMs;
    while (!signal?.aborted) {
      const task = this.paused ? null : this.claimTask();
      if (task) return task;

      const remaining = deadline - Date.now();
      if (remaining <= 0) return null;
      await this.waitForChange(remaining, signal);
    }
    return null;
  }

  get(id: string): Prompt | undefined {
    return this.prompts.get(id);
  }

  findByNumber(number: number): Prompt | undefined {
    for (const prompt of this.prompts.values()) {
      if (prompt.number === number) return prompt;
    }
    return undefined;
  }

  /** All prompts, newest first. */
  list(): Prompt[] {
    return [...this.prompts.values()].reverse();
  }

  /** Waits until every change so far is saved. For a clean shutdown. */
  async flush(): Promise<void> {
    await Promise.all(this.saving.values());
  }

  /** Calls `listener` on every change. Returns an unsubscribe function. */
  onChange(listener: (change: QueueChange) => void): () => void {
    this.changes.on("change", listener);
    return () => this.changes.off("change", listener);
  }

  private claimTask(): AgentTask | null {
    const { game } = this.options.settings();
    for (const lost of this.withStatus("delivered")) {
      if (Date.now() - lost.history.at(-1)!.at.getTime() > DELIVERY_TIMEOUT_MS) {
        this.move(lost, "approved", { kind: "system" }, "The AI never confirmed it; sending it again");
      }
    }

    const undo = this.oldestWithStatus("undo_requested");
    if (undo) return { kind: "undo", prompt: this.move(undo, "undoing", { kind: "system" }), game };

    const build = this.oldestWithStatus("approved");
    if (build) return { kind: "build", prompt: this.move(build, "delivered", { kind: "system" }), game };

    return null;
  }

  private moveById(id: string, to: PromptStatus, by: Actor, note?: string): Prompt | undefined {
    const prompt = this.prompts.get(id);
    return prompt && this.move(prompt, to, by, note);
  }

  /** Disallowed moves are ignored and return the prompt unchanged. */
  private move(prompt: Prompt, to: PromptStatus, by: Actor, note?: string): Prompt {
    if (!canMove(prompt.status, to)) return prompt;
    prompt.status = to;
    prompt.history.push({ status: to, by, at: new Date(), ...(note ? { note } : {}) });
    this.changed(prompt);
    return prompt;
  }

  private changed(prompt: Prompt): void {
    const snapshot = structuredClone(prompt);
    this.save(prompt.id, () => this.options.store.save(snapshot));
    this.emit({ type: "prompt", prompt });
  }

  private save(key: string, write: () => Promise<void>): void {
    const previous = this.saving.get(key) ?? Promise.resolve();
    const next = previous
      .then(write)
      .catch((error: unknown) => this.options.onError?.(error))
      .finally(() => {
        if (this.saving.get(key) === next) this.saving.delete(key);
      });
    this.saving.set(key, next);
  }

  /** Keeps memory bounded on long-running servers. Only drops finished prompts. */
  private forgetOldest(): void {
    if (this.prompts.size <= MEMORY_LIMIT) return;
    for (const [id, prompt] of this.prompts) {
      if (["done", "failed", "skipped", "undone"].includes(prompt.status)) {
        this.prompts.delete(id);
        return;
      }
    }
  }

  private oldestWithStatus(status: PromptStatus): Prompt | undefined {
    return this.withStatus(status)[0];
  }

  /** Oldest first, which is also the order the AI gets them in. */
  private withStatus(status: PromptStatus): Prompt[] {
    return [...this.prompts.values()].filter((prompt) => prompt.status === status);
  }

  private emit(change: QueueChange): void {
    this.changes.emit("change", change);
  }

  private waitForChange(timeoutMs: number, signal?: AbortSignal): Promise<void> {
    return new Promise((resolve) => {
      const done = () => {
        clearTimeout(timer);
        this.changes.off("change", done);
        signal?.removeEventListener("abort", done);
        resolve();
      };
      const timer = setTimeout(done, timeoutMs);
      this.changes.on("change", done);
      signal?.addEventListener("abort", done);
    });
  }
}
