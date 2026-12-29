import type { Prompt } from "@chatswarm/core";
import type { Database } from "./db.js";

/** Where one streamer's prompts are kept. The queue holds a working copy in memory. */
export interface PromptStore {
  /** Prompts to show after a restart: the most recent ones, oldest first. */
  loadRecent(limit: number): Promise<Prompt[]>;
  /** Highest prompt number used so far, or 0. */
  lastNumber(): Promise<number>;
  save(prompt: Prompt): Promise<void>;
  /** Records a donation as seen. Returns false if it was already seen (a duplicate delivery). */
  markSeen(donationKey: string): Promise<boolean>;
  /** All prompts created since `since`, oldest first. For stats. */
  since(since: Date): Promise<Prompt[]>;
  /** Viewers whose ideas are ignored, lowercase. */
  blockedViewers(): Promise<string[]>;
  setBlocked(viewer: string, blocked: boolean): Promise<void>;
  isPaused(): Promise<boolean>;
  setPaused(paused: boolean): Promise<void>;
}

export function postgresPromptStore(db: Database, streamerId: string): PromptStore {
  return {
    async loadRecent(limit) {
      const rows = await db.query<{ data: Prompt }>(
        "SELECT data FROM prompts WHERE streamer_id = $1 ORDER BY number DESC LIMIT $2",
        [streamerId, limit],
      );
      return rows.map((row) => revive(row.data)).reverse();
    },

    async lastNumber() {
      const [row] = await db.query<{ max: number | null }>("SELECT max(number) AS max FROM prompts WHERE streamer_id = $1", [
        streamerId,
      ]);
      return row?.max ?? 0;
    },

    async save(prompt) {
      await db.query(
        `INSERT INTO prompts (id, streamer_id, number, status, data) VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (id) DO UPDATE SET status = $4, data = $5`,
        [prompt.id, streamerId, prompt.number, prompt.status, JSON.stringify(prompt)],
      );
    },

    async since(since) {
      const rows = await db.query<{ data: Prompt }>(
        "SELECT data FROM prompts WHERE streamer_id = $1 AND created_at >= $2 ORDER BY number",
        [streamerId, since],
      );
      return rows.map((row) => revive(row.data));
    },

    async markSeen(donationKey) {
      const rows = await db.query(
        "INSERT INTO seen_donations (streamer_id, donation_key) VALUES ($1, $2) ON CONFLICT DO NOTHING RETURNING 1",
        [streamerId, donationKey],
      );
      return rows.length > 0;
    },

    async blockedViewers() {
      const rows = await db.query<{ viewer: string }>(
        "SELECT viewer FROM blocked_viewers WHERE streamer_id = $1 ORDER BY viewer",
        [streamerId],
      );
      return rows.map((row) => row.viewer);
    },

    async setBlocked(viewer, blocked) {
      await db.query(
        blocked
          ? "INSERT INTO blocked_viewers (streamer_id, viewer) VALUES ($1, $2) ON CONFLICT DO NOTHING"
          : "DELETE FROM blocked_viewers WHERE streamer_id = $1 AND viewer = $2",
        [streamerId, viewer],
      );
    },

    async isPaused() {
      const [row] = await db.query<{ paused: boolean }>("SELECT paused FROM streamers WHERE id = $1", [streamerId]);
      return row?.paused ?? false;
    },

    async setPaused(paused) {
      await db.query("UPDATE streamers SET paused = $2 WHERE id = $1", [streamerId, paused]);
    },
  };
}

/** For tests and anything that does not need to survive a restart. */
export function memoryPromptStore(): PromptStore {
  const prompts = new Map<string, Prompt>();
  const seen = new Set<string>();
  const blocked = new Set<string>();
  let paused = false;
  return {
    async loadRecent(limit) {
      return [...prompts.values()].slice(-limit);
    },
    async lastNumber() {
      return Math.max(0, ...[...prompts.values()].map((p) => p.number));
    },
    async save(prompt) {
      prompts.set(prompt.id, structuredClone(prompt));
    },
    async markSeen(key) {
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    },
    async since(since) {
      return [...prompts.values()].filter((p) => p.history[0]!.at >= since);
    },
    async blockedViewers() {
      return [...blocked].sort();
    },
    async setBlocked(viewer, isBlocked) {
      if (isBlocked) blocked.add(viewer);
      else blocked.delete(viewer);
    },
    async isPaused() {
      return paused;
    },
    async setPaused(isPaused) {
      paused = isPaused;
    },
  };
}

/** JSON turns dates into strings; turn them back. */
function revive(prompt: Prompt): Prompt {
  return {
    ...prompt,
    donation: { ...prompt.donation, receivedAt: new Date(prompt.donation.receivedAt) },
    history: prompt.history.map((change) => ({ ...change, at: new Date(change.at) })),
  };
}
