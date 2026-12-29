import type { Donation, Money } from "./donation.js";

/**
 * A viewer's idea on its way to the streamer's AI.
 *
 * The history is the source of truth: `status` is always the status of the
 * last history entry. Keeping every step makes undo, the moderator log and
 * stats fall out for free.
 */
export interface Prompt {
  id: string;
  /** Short number shown on stream and used in chat commands ("!approve 12"). */
  number: number;
  donation: Donation;
  text: string;
  safety: SafetyVerdict;
  status: PromptStatus;
  history: PromptChange[];
}

/**
 * pending         waiting for a moderator or the streamer
 * approved        cleared, waiting for the AI to pick it up
 * delivered       handed to the AI
 * building        the AI reported it started
 * done            the AI reported it finished
 * failed          the AI reported it could not build it
 * skipped         rejected by a moderator, the streamer or the safety check
 * undo_requested  someone asked to take a finished prompt back out of the game
 * undoing         the undo was handed to the AI
 * undone          the AI reverted the change
 */
export type PromptStatus =
  "pending" | "approved" | "delivered" | "building" | "done" | "failed" | "skipped" | "undo_requested" | "undoing" | "undone";

export interface PromptChange {
  status: PromptStatus;
  by: Actor;
  at: Date;
  note?: string;
}

export type Actor = { kind: "system" } | { kind: "agent" } | { kind: "moderator"; name: string };

export interface SafetyVerdict {
  /** ok: nothing found. warn: show moderators a warning. block: skip automatically. */
  level: "ok" | "warn" | "block";
  reason?: string;
  /** True when the AI check looked at it, not only the built-in rules. Auto-approve requires it. */
  reviewedByAi?: boolean;
}

const ALLOWED_MOVES: Record<PromptStatus, readonly PromptStatus[]> = {
  pending: ["approved", "skipped"],
  approved: ["delivered", "skipped"],
  // Back to "approved" when the AI never confirmed it got the idea, e.g. the server restarted mid-delivery.
  delivered: ["building", "done", "failed", "approved"],
  building: ["done", "failed"],
  done: ["undo_requested"],
  failed: [],
  skipped: [],
  undo_requested: ["undoing", "done"],
  // Back to "done" when the AI could not revert the change.
  undoing: ["undone", "done"],
  undone: [],
};

/**
 * Whether a prompt in `from` can move to `to`. Callers treat a disallowed move
 * as a no-op rather than an error: two moderators approving the same prompt,
 * or an agent reporting "done" twice, should not break anything.
 */
export function canMove(from: PromptStatus, to: PromptStatus): boolean {
  return ALLOWED_MOVES[from].includes(to);
}

/** What a streamer's viewers did with ChatSwarm over a period. */
export interface PromptStats {
  prompts: number;
  /** Built into the game (done, including ones later undone). */
  built: number;
  skipped: number;
  /** Money that came in with prompts, per currency, largest first. */
  money: { currency: string; amount: number }[];
  /** Viewers who sent the most prompts. */
  topViewers: { viewer: string; prompts: number }[];
}

/** Summarizes prompts from real viewers. Dashboard test prompts are left out. */
export function summarize(prompts: Prompt[]): PromptStats {
  const real = prompts.filter((prompt) => prompt.donation.source !== "test");
  const money = new Map<string, number>();
  const viewers = new Map<string, number>();
  for (const { donation } of real) {
    money.set(donation.money.currency, (money.get(donation.money.currency) ?? 0) + donation.money.amount);
    viewers.set(donation.viewer, (viewers.get(donation.viewer) ?? 0) + 1);
  }
  const wasBuilt = (prompt: Prompt) => prompt.history.some((change) => change.status === "done");

  return {
    prompts: real.length,
    built: real.filter(wasBuilt).length,
    skipped: real.filter((prompt) => prompt.status === "skipped").length,
    money: [...money]
      .map(([currency, amount]) => ({ currency, amount: Math.round(amount * 100) / 100 }))
      .sort((a, b) => b.amount - a.amount),
    topViewers: [...viewers]
      .map(([viewer, count]) => ({ viewer, prompts: count }))
      .sort((a, b) => b.prompts - a.prompts)
      .slice(0, 5),
  };
}

/**
 * An idea as anyone may see it on a streamer's public page: only ideas that
 * moderators let through, with the steps after approval simplified.
 */
export interface PublicIdea {
  number: number;
  viewer: string;
  text: string;
  status: "next" | "building" | "done" | "failed" | "undone";
}

export interface PublicChannel {
  displayName: string;
  /** What the streamer is building, or empty. */
  game: string;
  paused: boolean;
  ideas: PublicIdea[];
}

const PUBLIC_STATUS: Partial<Record<PromptStatus, PublicIdea["status"]>> = {
  approved: "next",
  delivered: "next",
  building: "building",
  done: "done",
  undo_requested: "done",
  undoing: "done",
  failed: "failed",
  undone: "undone",
};

/** The public view of a prompt, or undefined for prompts nobody approved (pending, skipped). */
export function publicIdea(prompt: Prompt): PublicIdea | undefined {
  const status = PUBLIC_STATUS[prompt.status];
  if (!status) return undefined;
  return { number: prompt.number, viewer: prompt.donation.viewer, text: prompt.text, status };
}

/**
 * An idea as the OBS overlay sees it. The overlay key sits in OBS and may end
 * up on stream, so it only gets ideas a moderator (or AI-reviewed
 * auto-approve) let through: no pending or blocked ideas, safety notes,
 * moderator names or raw donation messages.
 */
export type OverlayIdea =
  | {
      id: string;
      number: number;
      status: Exclude<PromptStatus, "pending" | "skipped">;
      text: string;
      viewer: string;
      money: Money;
      /** It went to the AI before and came back after a lost delivery; its alert already played. */
      wasDelivered: boolean;
    }
  /** Skipped after approval: just enough for the overlay to drop it. */
  | { id: string; number: number; status: "skipped" };

/** The overlay's view of a prompt, or undefined for prompts that were never approved. */
export function overlayIdea(prompt: Prompt): OverlayIdea | undefined {
  const { id, number, status, text, history } = prompt;
  if (!history.some((change) => change.status === "approved")) return undefined;
  if (status === "skipped") return { id, number, status };
  if (status === "pending") return undefined;
  const { viewer, money } = prompt.donation;
  return { id, number, status, text, viewer, money, wasDelivered: history.some((change) => change.status === "delivered") };
}
