import type { FastifyBaseLogger } from "fastify";
import type { Database } from "./db.js";

/** How long viewer ideas and donation records are kept. The privacy page promises this. */
export const RETENTION_DAYS = 90;
const DAY_MS = 86_400_000;

/** Deletes prompts and seen-donation records older than RETENTION_DAYS. Returns how many rows went. */
export async function deleteOldData(db: Database, now = new Date()): Promise<number> {
  const cutoff = new Date(now.getTime() - RETENTION_DAYS * DAY_MS);
  const prompts = await db.query("DELETE FROM prompts WHERE created_at < $1 RETURNING 1", [cutoff]);
  const donations = await db.query("DELETE FROM seen_donations WHERE seen_at < $1 RETURNING 1", [cutoff]);
  return prompts.length + donations.length;
}

/** Runs the cleanup now and then once a day for as long as the server runs. */
export function keepDataTidy(db: Database, log: FastifyBaseLogger): void {
  const run = () =>
    deleteOldData(db).then(
      (deleted) => deleted && log.info(`Deleted ${deleted} records older than ${RETENTION_DAYS} days`),
      (error: unknown) => log.warn({ error }, "Could not delete old data"),
    );
  void run();
  setInterval(run, DAY_MS).unref();
}
