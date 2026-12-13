import { createCipheriv, createDecipheriv, createHash, randomBytes, timingSafeEqual } from "node:crypto";

/**
 * Encrypts platform tokens before they are stored, so a database leak alone
 * does not expose anyone's Twitch, YouTube or Streamlabs account.
 */
export class Secrets {
  private readonly key: Buffer;

  /** `encryptionKey` is any string; it is stretched to a 256-bit key. */
  constructor(encryptionKey: string) {
    this.key = createHash("sha256").update(encryptionKey).digest();
  }

  encrypt(value: unknown): string {
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", this.key, iv);
    const data = Buffer.concat([cipher.update(JSON.stringify(value), "utf8"), cipher.final()]);
    return [iv, cipher.getAuthTag(), data].map((part) => part.toString("base64")).join(".");
  }

  /**
   * Returns undefined for a value sealed with another key, e.g. after
   * ENCRYPTION_KEY changed. Callers treat that as "not connected", so the
   * streamer logs in again instead of the server failing to start.
   */
  decrypt<T>(sealed: string): T | undefined {
    try {
      const [iv, tag, data] = sealed.split(".").map((part) => Buffer.from(part, "base64"));
      const decipher = createDecipheriv("aes-256-gcm", this.key, iv!);
      decipher.setAuthTag(tag!);
      return JSON.parse(Buffer.concat([decipher.update(data!), decipher.final()]).toString("utf8")) as T;
    } catch {
      return undefined;
    }
  }
}

export function newKey(): string {
  return randomBytes(24).toString("base64url");
}

/** Keys are looked up by hash, so the lookup table never holds a usable key. */
export function hashKey(key: string): string {
  return createHash("sha256").update(key).digest("hex");
}

/** Compares a secret someone sent with the real one without leaking how much matched. */
export function sameSecret(given: string, expected: string): boolean {
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}
