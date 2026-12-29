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
  /** Minimum amount per currency. Other currencies need roughly the USD minimum. */
  minimums: Record<string, number>;
}

export const DEFAULT_RULES: SwarmRules = {
  keyword: "!swarm",
  maxLength: 300,
  minimums: { USD: 5, EUR: 5, GBP: 5, BITS: 500, KICKS: 500 },
};

/**
 * About how much one dollar is, for currencies streamers set no price for.
 * Rough on purpose: it only has to stop a 1 yen tip from buying an idea.
 */
const PER_DOLLAR: Record<string, number> = {
  AUD: 1.5,
  BRL: 5,
  CAD: 1.4,
  CHF: 0.9,
  CLP: 900,
  COP: 4000,
  CZK: 22,
  DKK: 7,
  HKD: 8,
  HUF: 350,
  IDR: 16000,
  INR: 85,
  JPY: 150,
  KRW: 1400,
  MXN: 18,
  NOK: 10,
  NZD: 1.7,
  PHP: 57,
  PLN: 4,
  RUB: 90,
  SEK: 10,
  SGD: 1.3,
  THB: 34,
  TRY: 40,
  TWD: 32,
  VND: 25000,
};

function minimumFor(currency: string, minimums: SwarmRules["minimums"]): number {
  return minimums[currency] ?? (minimums.USD ?? 0) * (PER_DOLLAR[currency] ?? 1);
}

/** Longest viewer name shown anywhere. Twitch and Kick names fit; free-text tip names get cut. */
const MAX_VIEWER_NAME = 25;

/**
 * The viewer's name as chat, the overlay, the public page and the AI see it.
 * Tip services let viewers type any name, so it is untrusted text like the
 * idea itself, but nobody moderates it. Only letters, digits, "_" and "-"
 * are kept: no links, tags, commands or invisible characters. A name that
 * ends up empty becomes "Anonymous".
 */
export function cleanViewerName(name: string): string {
  return (
    name
      .normalize("NFKC")
      .replace(/[^\p{L}\p{N}_-]/gu, "")
      .slice(0, MAX_VIEWER_NAME) || "Anonymous"
  );
}

/**
 * Returns the viewer's prompt if this donation should become one, or null if it
 * is a normal donation (no keyword, empty prompt, or below the minimum).
 */
export function extractPrompt(donation: Donation, rules: SwarmRules): string | null {
  const { amount, currency } = donation.money;
  // Test ideas are free.
  if (donation.source !== "test" && amount < minimumFor(currency.toUpperCase(), rules.minimums)) return null;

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
