import { createHash, randomBytes } from "node:crypto";
import type { Platform } from "@chatswarm/core";
export type OAuthName = Platform | BotLogin | "streamlabs" | "streamelements";
/** Logins for the ChatSwarm bot accounts. They use the same apps as the streamer logins. */
export type BotLogin = `${Platform}_bot`;

export interface TokenSet {
  accessToken: string;
  refreshToken?: string;
  /** Milliseconds since epoch. Absent for tokens that do not expire. */
  expiresAt?: number;
  scope?: string[];
}

export interface Profile {
  id: string;
  login: string;
  displayName: string;
}

export interface ClientCredentials {
  clientId: string;
  clientSecret: string;
}

/** Everything ChatSwarm needs to log in with, or connect, one OAuth service. */
export interface OAuthProvider {
  readonly name: OAuthName;
  readonly clientId: string;
  /** Starts a login. Keep `verifier` (in a signed cookie) for `exchange`. */
  start(redirectUri: string): { url: string; state: string; verifier: string };
  exchange(code: string, verifier: string, redirectUri: string): Promise<TokenSet>;
  refresh(tokens: TokenSet): Promise<TokenSet>;
  profile(tokens: TokenSet): Promise<Profile>;
}

interface ProviderSpec {
  authorizeUrl: string;
  tokenUrl: string;
  scopes: string[];
  extraParams?: Record<string, string>;
  profile(accessToken: string, clientId: string): Promise<Profile>;
}

const twitch = {
  authorizeUrl: "https://id.twitch.tv/oauth2/authorize",
  tokenUrl: "https://id.twitch.tv/oauth2/token",
  async profile(accessToken: string, clientId: string): Promise<Profile> {
    const body = await getJson<{ data: { id: string; login: string; display_name: string }[] }>(
      "https://api.twitch.tv/helix/users",
      { authorization: `Bearer ${accessToken}`, "client-id": clientId },
    );
    const user = body.data[0]!;
    return { id: user.id, login: user.login, displayName: user.display_name };
  },
};

const youtube = {
  authorizeUrl: "https://accounts.google.com/o/oauth2/v2/auth",
  tokenUrl: "https://oauth2.googleapis.com/token",
  // Without these Google returns no refresh token, and access tokens last an hour.
  extraParams: { access_type: "offline", prompt: "consent" },
  async profile(accessToken: string): Promise<Profile> {
    const body = await getJson<{ items: { id: string; snippet: { title: string; customUrl?: string } }[] }>(
      "https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true",
      { authorization: `Bearer ${accessToken}` },
    );
    const channel = body.items[0];
    if (!channel) throw new Error("This Google account has no YouTube channel");
    return { id: channel.id, login: channel.snippet.customUrl ?? channel.id, displayName: channel.snippet.title };
  },
};

const kick = {
  authorizeUrl: "https://id.kick.com/oauth/authorize",
  tokenUrl: "https://id.kick.com/oauth/token",
  async profile(accessToken: string): Promise<Profile> {
    const body = await getJson<{ data: { user_id: number; name: string }[] }>("https://api.kick.com/public/v1/users", {
      authorization: `Bearer ${accessToken}`,
    });
    const user = body.data[0]!;
    return { id: String(user.user_id), login: user.name, displayName: user.name };
  },
};

/**
 * Each platform has two logins: the streamer's (reads donations) and the
 * ChatSwarm bot's (talks in chat). Both use the same app credentials.
 */
const SPECS: Record<OAuthName, ProviderSpec> = {
  // Streamers: cheers. Kick also needs channel:read and events:subscribe for gifts and chat webhooks.
  // moderation:read lets ChatSwarm give the channel's Twitch mods access to the queue.
  twitch: { ...twitch, scopes: ["bits:read", "moderation:read"] },
  youtube: { ...youtube, scopes: ["https://www.googleapis.com/auth/youtube.readonly"] },
  kick: { ...kick, scopes: ["user:read", "channel:read", "events:subscribe"] },
  // Bots. Posting in YouTube live chat needs the broader force-ssl scope; only the bot gets it.
  twitch_bot: { ...twitch, scopes: ["chat:read", "chat:edit"], extraParams: { force_verify: "true" } },
  youtube_bot: { ...youtube, scopes: ["https://www.googleapis.com/auth/youtube.force-ssl"] },
  kick_bot: { ...kick, scopes: ["user:read", "chat:write"] },
  streamlabs: {
    authorizeUrl: "https://streamlabs.com/api/v2.0/authorize",
    tokenUrl: "https://streamlabs.com/api/v2.0/token",
    scopes: ["donations.read", "socket.token"],
    async profile(accessToken) {
      const body = await getJson<{ streamlabs: { id: number; display_name: string } }>("https://streamlabs.com/api/v2.0/user", {
        authorization: `Bearer ${accessToken}`,
      });
      return { id: String(body.streamlabs.id), login: body.streamlabs.display_name, displayName: body.streamlabs.display_name };
    },
  },
  // Needs an approved StreamElements OAuth app. Until then, streamers can paste their JWT.
  streamelements: {
    authorizeUrl: "https://api.streamelements.com/oauth2/authorize",
    tokenUrl: "https://api.streamelements.com/oauth2/token",
    scopes: ["tips:read"],
    async profile(accessToken) {
      const body = await getJson<{ _id: string; username: string; displayName?: string }>(
        "https://api.streamelements.com/kappa/v2/channels/me",
        { authorization: `oAuth ${accessToken}` },
      );
      return { id: body._id, login: body.username, displayName: body.displayName ?? body.username };
    },
  },
};

/**
 * One OAuth implementation for every service. Differences between services
 * live in the SPECS table above. PKCE and `state` are always used, which
 * every service here accepts and Kick requires.
 */
export function oauthProvider(name: OAuthName, client: ClientCredentials): OAuthProvider {
  const spec = SPECS[name];

  const requestTokens = async (params: Record<string, string>): Promise<TokenSet> => {
    const response = await fetch(spec.tokenUrl, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
      body: new URLSearchParams({ client_id: client.clientId, client_secret: client.clientSecret, ...params }),
    });
    if (!response.ok) throw new Error(`${name} token request failed: HTTP ${response.status}`);
    const body = (await response.json()) as {
      access_token: string;
      refresh_token?: string;
      expires_in?: number;
      scope?: string | string[];
    };
    return {
      accessToken: body.access_token,
      ...(body.refresh_token ? { refreshToken: body.refresh_token } : {}),
      ...(body.expires_in ? { expiresAt: Date.now() + body.expires_in * 1000 } : {}),
      ...(body.scope ? { scope: Array.isArray(body.scope) ? body.scope : body.scope.split(/[ ,]/) } : {}),
    };
  };

  return {
    name,
    clientId: client.clientId,

    start(redirectUri) {
      const state = randomBytes(16).toString("base64url");
      const verifier = randomBytes(32).toString("base64url");
      const challenge = createHash("sha256").update(verifier).digest("base64url");
      const params = new URLSearchParams({
        response_type: "code",
        client_id: client.clientId,
        redirect_uri: redirectUri,
        scope: spec.scopes.join(" "),
        state,
        code_challenge: challenge,
        code_challenge_method: "S256",
        ...spec.extraParams,
      });
      return { url: `${spec.authorizeUrl}?${params}`, state, verifier };
    },

    exchange(code, verifier, redirectUri) {
      return requestTokens({ grant_type: "authorization_code", code, code_verifier: verifier, redirect_uri: redirectUri });
    },

    async refresh(tokens) {
      if (!tokens.refreshToken) return tokens;
      const fresh = await requestTokens({ grant_type: "refresh_token", refresh_token: tokens.refreshToken });
      // Google does not always send a new refresh token; keep the old one then.
      return { ...fresh, refreshToken: fresh.refreshToken ?? tokens.refreshToken };
    },

    profile(tokens) {
      return spec.profile(tokens.accessToken, client.clientId);
    },
  };
}

/** The token Streamlabs' Socket API wants, which differs from the OAuth token. */
export async function streamlabsSocketToken(accessToken: string): Promise<string> {
  const body = await getJson<{ socket_token: string }>("https://streamlabs.com/api/v2.0/socket/token", {
    authorization: `Bearer ${accessToken}`,
  });
  return body.socket_token;
}

async function getJson<T>(url: string, headers: Record<string, string>): Promise<T> {
  const response = await fetch(url, { headers: { accept: "application/json", ...headers } });
  if (!response.ok) throw new Error(`GET ${new URL(url).pathname} failed: HTTP ${response.status}`);
  return (await response.json()) as T;
}
