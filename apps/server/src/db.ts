import pg from "pg";
import { PGlite } from "@electric-sql/pglite";

/**
 * The one thing the rest of the code needs from a database: run a query.
 * Backed by real Postgres in production and by PGlite (Postgres compiled to
 * WebAssembly, in-process) for local testing, so there is nothing to install.
 */
export interface Database {
  query<Row = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<Row[]>;
  close(): Promise<void>;
}

/** Postgres if `url` is set, otherwise PGlite stored in `localDir` (or in memory if that is unset too). */
export async function openDatabase(url: string | undefined, localDir?: string): Promise<Database> {
  const db = url ? postgres(url) : await pglite(localDir);
  await migrate(db);
  return db;
}

function postgres(url: string): Database {
  const pool = new pg.Pool({ connectionString: url });
  return {
    async query(sql, params) {
      return (await pool.query(sql, params)).rows;
    },
    close: () => pool.end(),
  };
}

async function pglite(dir?: string): Promise<Database> {
  const db = dir ? new PGlite(dir) : new PGlite();
  await db.waitReady;
  return {
    async query<Row>(sql: string, params?: unknown[]) {
      return (await db.query<Row>(sql, params)).rows;
    },
    close: () => db.close(),
  };
}

/** Idempotent schema setup. Add new statements at the end; never edit old ones. */
const MIGRATIONS = [
  `CREATE TABLE IF NOT EXISTS streamers (
    id uuid PRIMARY KEY,
    display_name text NOT NULL,
    settings jsonb NOT NULL,
    keys text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS streamer_keys (
    key_hash text PRIMARY KEY,
    streamer_id uuid NOT NULL REFERENCES streamers(id) ON DELETE CASCADE,
    kind text NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS platform_accounts (
    platform text NOT NULL,
    platform_user_id text NOT NULL,
    streamer_id uuid NOT NULL REFERENCES streamers(id) ON DELETE CASCADE,
    login text NOT NULL,
    display_name text NOT NULL,
    tokens text NOT NULL,
    PRIMARY KEY (platform, platform_user_id)
  )`,
  `CREATE TABLE IF NOT EXISTS donation_tools (
    streamer_id uuid NOT NULL REFERENCES streamers(id) ON DELETE CASCADE,
    tool text NOT NULL,
    secret text NOT NULL,
    PRIMARY KEY (streamer_id, tool)
  )`,
  `CREATE TABLE IF NOT EXISTS prompts (
    id uuid PRIMARY KEY,
    streamer_id uuid NOT NULL REFERENCES streamers(id) ON DELETE CASCADE,
    number integer NOT NULL,
    status text NOT NULL,
    data jsonb NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (streamer_id, number)
  )`,
  `CREATE INDEX IF NOT EXISTS prompts_by_streamer ON prompts (streamer_id, created_at DESC)`,
  `CREATE TABLE IF NOT EXISTS seen_donations (
    streamer_id uuid NOT NULL REFERENCES streamers(id) ON DELETE CASCADE,
    donation_key text NOT NULL,
    seen_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (streamer_id, donation_key)
  )`,
  `CREATE TABLE IF NOT EXISTS bot_accounts (
    platform text PRIMARY KEY,
    platform_user_id text NOT NULL,
    login text NOT NULL,
    tokens text NOT NULL
  )`,
  // Subscriptions were removed; clean up local databases from before that.
  `ALTER TABLE streamers DROP COLUMN IF EXISTS plan, DROP COLUMN IF EXISTS stripe_customer_id`,
  // Accounts created by a moderator logging in do not run a swarm until they start streaming with ChatSwarm.
  `ALTER TABLE streamers ADD COLUMN IF NOT EXISTS streaming boolean NOT NULL DEFAULT true`,
  // Who may moderate whose queue. login is lowercase; platform_user_id is unknown for mods added by hand.
  `CREATE TABLE IF NOT EXISTS moderators (
    streamer_id uuid NOT NULL REFERENCES streamers(id) ON DELETE CASCADE,
    platform text NOT NULL,
    login text NOT NULL,
    platform_user_id text,
    source text NOT NULL,
    PRIMARY KEY (streamer_id, platform, login)
  )`,
  // Viewers whose !swarm ideas a streamer ignores. viewer is the lowercase display name.
  `CREATE TABLE IF NOT EXISTS blocked_viewers (
    streamer_id uuid NOT NULL REFERENCES streamers(id) ON DELETE CASCADE,
    viewer text NOT NULL,
    PRIMARY KEY (streamer_id, viewer)
  )`,
  // Raised on logout to end every session of the account. Session cookies carry the version they were made with.
  `ALTER TABLE streamers ADD COLUMN IF NOT EXISTS session_version integer NOT NULL DEFAULT 0`,
  // Kept so a restart in the middle of a stream never undoes a Pause or Panic.
  `ALTER TABLE streamers ADD COLUMN IF NOT EXISTS paused boolean NOT NULL DEFAULT false`,
];

async function migrate(db: Database): Promise<void> {
  for (const statement of MIGRATIONS) await db.query(statement);
}
