import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { Database } from "../db.js";

const SESSION_COOKIE = "chatswarm_session";
const THIRTY_DAYS = 60 * 60 * 24 * 30;

/**
 * Who is logged in. The cookie is signed and names the account plus its
 * session version; logging out raises the version, which ends that
 * account's sessions on every device at once. Cookies from before versions
 * existed count as version 0.
 */
export class Sessions {
  constructor(
    private readonly db: Database,
    private readonly options: {
      /** Send the cookie over HTTPS only. */
      secure: boolean;
      /** The server owner's account. Undefined means there is no admin. */
      adminAccountId: string | undefined;
    },
  ) {}

  /** The logged-in account's id, or undefined if there is no valid session. */
  async accountId(request: FastifyRequest): Promise<string | undefined> {
    const raw = request.cookies[SESSION_COOKIE];
    if (!raw) return undefined;
    const { valid, value } = request.unsignCookie(raw);
    if (!valid || !value) return undefined;
    const [id, version = "0"] = value.split(":");
    const [row] = await this.db.query<{ session_version: number }>("SELECT session_version FROM streamers WHERE id = $1", [id]);
    return row && String(row.session_version) === version ? id : undefined;
  }

  /** Whether the server owner is logged in here. */
  async isAdmin(request: FastifyRequest): Promise<boolean> {
    const { adminAccountId } = this.options;
    return adminAccountId !== undefined && (await this.accountId(request)) === adminAccountId;
  }

  async start(reply: FastifyReply, accountId: string): Promise<void> {
    const [row] = await this.db.query<{ session_version: number }>("SELECT session_version FROM streamers WHERE id = $1", [
      accountId,
    ]);
    reply.setCookie(SESSION_COOKIE, `${accountId}:${row?.session_version ?? 0}`, {
      path: "/",
      httpOnly: true,
      sameSite: "lax",
      secure: this.options.secure,
      signed: true,
      maxAge: THIRTY_DAYS,
    });
  }

  /** Logs out here and on every other device. */
  async end(request: FastifyRequest, reply: FastifyReply): Promise<void> {
    const id = await this.accountId(request);
    if (id) await this.db.query("UPDATE streamers SET session_version = session_version + 1 WHERE id = $1", [id]);
    reply.clearCookie(SESSION_COOKIE, { path: "/" });
  }
}

const loggedInAccounts = new WeakMap<FastifyRequest, string>();

/**
 * Registers routes that need a logged-in account. Every route `routes` adds
 * answers 401 without a valid session, so a new route cannot forget the check.
 */
export function loggedIn(app: FastifyInstance, sessions: Sessions, routes: (scope: FastifyInstance) => void): void {
  void app.register(async (scope) => {
    scope.addHook("preHandler", async (request, reply) => {
      const id = await sessions.accountId(request);
      if (!id) return reply.code(401).send({ error: "Not logged in" });
      loggedInAccounts.set(request, id);
    });
    routes(scope);
  });
}

/** The account behind a request inside `loggedIn`. Throws anywhere else, so a misplaced route fails loudly. */
export function accountOf(request: FastifyRequest): string {
  const id = loggedInAccounts.get(request);
  if (!id) throw new Error("accountOf() used on a route outside loggedIn()");
  return id;
}
