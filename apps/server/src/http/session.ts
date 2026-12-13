import type { FastifyReply, FastifyRequest } from "fastify";

const SESSION_COOKIE = "chatswarm_session";
const THIRTY_DAYS = 60 * 60 * 24 * 30;

/** The logged-in streamer's id, from the signed session cookie. */
export function sessionStreamerId(request: FastifyRequest): string | undefined {
  const raw = request.cookies[SESSION_COOKIE];
  if (!raw) return undefined;
  const { valid, value } = request.unsignCookie(raw);
  return valid ? (value ?? undefined) : undefined;
}

export function startSession(reply: FastifyReply, streamerId: string, secure: boolean): void {
  reply.setCookie(SESSION_COOKIE, streamerId, {
    path: "/",
    httpOnly: true,
    sameSite: "lax",
    secure,
    signed: true,
    maxAge: THIRTY_DAYS,
  });
}

export function endSession(reply: FastifyReply): void {
  reply.clearCookie(SESSION_COOKIE, { path: "/" });
}
