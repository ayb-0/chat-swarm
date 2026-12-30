import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { ClientCredentials, OAuthName } from "./oauth.js";
import { newKey } from "./secrets.js";

export interface Config {
  port: number;
  /** Where people reach this server, e.g. https://chatswarm.gg. Used in OAuth redirects and links. */
  publicUrl: string;
  /** Postgres connection string. Without it, a local PGlite database in `localDataDir` is used. */
  databaseUrl: string | undefined;
  localDataDir: string;
  sessionSecret: string;
  encryptionKey: string;
  /** The server owner's ChatSwarm account: may open /admin and connect the bots. Without it, nobody can. */
  adminAccountId: string | undefined;
  anthropicApiKey: string | undefined;
  /** Shown on the privacy policy and terms pages. */
  contactEmail: string | undefined;
  /** OAuth apps. A service without credentials is simply not offered. */
  oauth: Partial<Record<OAuthName, ClientCredentials>>;
  /** Adds "Log in as a test streamer". On by default outside production. */
  devMode: boolean;
}

/**
 * Reads configuration from environment variables (see .env.example).
 *
 * Nothing is required for local development: missing secrets are generated
 * once and kept in the local data folder. In production (NODE_ENV=production)
 * they must be set explicitly, so they never end up in a container's disk.
 * Blank counts as missing.
 */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const production = env.NODE_ENV === "production";
  const port = Number(env.PORT ?? 3000);
  const localDataDir = env.LOCAL_DATA_DIR ?? ".data";
  const secret = (name: string) => (env[name]?.trim() ? env[name] : production ? missing(name) : localSecret(localDataDir, name));

  return {
    port,
    // Render sets RENDER_EXTERNAL_URL, so PUBLIC_URL is only needed there for a custom domain.
    publicUrl: (env.PUBLIC_URL ?? env.RENDER_EXTERNAL_URL ?? `http://localhost:${port}`).replace(/\/$/, ""),
    databaseUrl: env.DATABASE_URL || undefined,
    localDataDir,
    sessionSecret: secret("SESSION_SECRET"),
    encryptionKey: secret("ENCRYPTION_KEY"),
    adminAccountId: env.ADMIN_ACCOUNT_ID?.trim() || undefined,
    anthropicApiKey: env.ANTHROPIC_API_KEY || undefined,
    contactEmail: env.CONTACT_EMAIL || undefined,
    oauth: {
      ...client(env, "twitch", "TWITCH"),
      ...client(env, "youtube", "GOOGLE"),
      ...client(env, "kick", "KICK"),
      ...client(env, "streamlabs", "STREAMLABS"),
      ...client(env, "streamelements", "STREAMELEMENTS"),
    },
    devMode: env.CHATSWARM_DEV_MODE ? env.CHATSWARM_DEV_MODE === "true" : !production,
  };
}

function missing(name: string): never {
  throw new Error(`Set ${name} in production. Use a long random string.`);
}

/** A secret generated on first use and kept in the local data folder. */
function localSecret(dir: string, name: string): string {
  const file = join(dir, "local-secrets.json");
  const secrets = existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as Record<string, string>) : {};
  if (!secrets[name]) {
    secrets[name] = newKey();
    mkdirSync(dir, { recursive: true });
    writeFileSync(file, JSON.stringify(secrets, null, 2));
  }
  return secrets[name];
}

function client(env: NodeJS.ProcessEnv, name: OAuthName, prefix: string): Partial<Record<OAuthName, ClientCredentials>> {
  const clientId = env[`${prefix}_CLIENT_ID`];
  const clientSecret = env[`${prefix}_CLIENT_SECRET`];
  return clientId && clientSecret ? { [name]: { clientId, clientSecret } } : {};
}
