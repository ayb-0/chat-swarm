import { describe, expect, it } from "vitest";
import { openDatabase } from "../src/db.js";
import { deleteOldData } from "../src/retention.js";

describe("Data retention", () => {
  it("deletes prompts and donation records older than 90 days", async () => {
    const db = await openDatabase(undefined);
    await db.query(
      `INSERT INTO streamers (id, display_name, settings, keys) VALUES ('00000000-0000-0000-0000-000000000001', 'S', '{}', '')`,
    );
    const streamer = "00000000-0000-0000-0000-000000000001";
    const insertPrompt = (id: string, number: number, age: string) =>
      db.query(
        `INSERT INTO prompts (id, streamer_id, number, status, data, created_at) VALUES ($1, $2, $3, 'done', '{}', now() - $4::interval)`,
        [id, streamer, number, age],
      );
    await insertPrompt("00000000-0000-0000-0000-00000000000a", 1, "100 days");
    await insertPrompt("00000000-0000-0000-0000-00000000000b", 2, "10 days");
    await db.query(
      `INSERT INTO seen_donations (streamer_id, donation_key, seen_at) VALUES ($1, 'old', now() - interval '100 days'), ($1, 'new', now())`,
      [streamer],
    );

    expect(await deleteOldData(db)).toBe(2);
    expect(await db.query("SELECT number FROM prompts")).toEqual([{ number: 2 }]);
    expect(await db.query("SELECT donation_key FROM seen_donations")).toEqual([{ donation_key: "new" }]);
    await db.close();
  });
});
