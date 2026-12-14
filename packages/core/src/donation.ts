/**
 * A donation from any platform, in one shape.
 *
 * Connectors translate platform events (Streamlabs tips, Twitch cheers,
 * Super Chats, Kicks) into this type, so nothing past the connector layer
 * ever needs to know where money came from.
 */
export interface Donation {
  /** Unique per source. Used to ignore duplicate deliveries. */
  id: string;
  source: DonationSource;
  viewer: string;
  money: Money;
  message: string;
  receivedAt: Date;
}

export type DonationSource =
  | "streamlabs"
  | "streamelements"
  | "twitch_bits"
  | "youtube_superchat"
  | "kick_kicks"
  /** Sent from the dashboard to try the setup. */
  | "test";

/**
 * Currency is an ISO code ("USD", "EUR") or a platform unit ("BITS", "KICKS").
 * Amounts are kept as sent so overlays can show exactly what the viewer gave.
 */
export interface Money {
  amount: number;
  currency: string;
}

export interface SwarmRules {
  /** Word that turns a donation into a prompt, e.g. "!swarm". */
  keyword: string;
  /** Longer prompts are cut, not rejected. */
  maxLength: number;
  /** Minimum amount per currency. Currencies without an entry have no minimum. */
  minimums: Record<string, number>;
  /** Ideas containing any of these (case-insensitive) are skipped without reaching moderators. */
  blockedWords: string[];
}

export const DEFAULT_RULES: SwarmRules = {
  keyword: "!swarm",
  maxLength: 300,
  minimums: { USD: 5, EUR: 5, GBP: 5, BITS: 500, KICKS: 500 },
  blockedWords: [],
};

/**
 * The first blocked word the text contains, if any. Matches inside words too,
 * because trolls write "xslurx"; streamers should list words that are never harmless.
 */
export function findBlockedWord(text: string, blockedWords: string[]): string | undefined {
  const lower = text.toLowerCase();
  return blockedWords.find((word) => word.trim() && lower.includes(word.trim().toLowerCase()));
}

/** Longest viewer name shown anywhere. Twitch and Kick names fit; free-text tip names get cut. */
const MAX_VIEWER_NAME = 25;

/**
 * The viewer's name as chat, the overlay, the public page and the AI see it.
 * Tip services let viewers type any name, so it is untrusted text like the
 * idea itself, but nobody moderates it. Only letters, digits, "_" and "-"
 * are kept: no links, tags, commands or invisible characters. A name that
 * ends up empty or contains a blocked word becomes "Anonymous".
 */
export function cleanViewerName(name: string, blockedWords: string[]): string {
  const clean = name.normalize("NFKC").replace(/[^\p{L}\p{N}_-]/gu, "").slice(0, MAX_VIEWER_NAME);
  return clean && !findBlockedWord(clean, blockedWords) ? clean : "Anonymous";
}

/**
 * Returns the viewer's prompt if this donation should become one, or null if it
 * is a normal donation (no keyword, empty prompt, or below the minimum).
 */
export function extractPrompt(donation: Donation, rules: SwarmRules): string | null {
  const minimum = rules.minimums[donation.money.currency.toUpperCase()] ?? 0;
  if (donation.money.amount < minimum) return null;

  const text = textAfterKeyword(donation.message, rules.keyword);
  if (!text) return null;
  return text.length > rules.maxLength ? text.slice(0, rules.maxLength).trimEnd() : text;
}

/**
 * The keyword must be the first real word of the message. Twitch puts cheermotes
 * such as "Cheer100" or "Kappa50" into cheer messages, usually up front, so
 * leading cheermotes are skipped. Inside the prompt only "CheerN" is removed,
 * because words like "mp5" or "level2" are real prompt content.
 */
function textAfterKeyword(message: string, keyword: string): string | null {
  const words = message.split(/\s+/).filter(Boolean);
  const start = words.findIndex((word) => !/^[a-z]+\d+$/i.test(word));
  if (start === -1 || words[start]!.toLowerCase() !== keyword.toLowerCase()) return null;

  const text = words
    .slice(start + 1)
    .filter((word) => !/^cheer\d+$/i.test(word))
    .join(" ");
  return text || null;
}
