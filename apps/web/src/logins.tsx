import type { Platform, ServerFeatures } from "@chatswarm/core";

const LOGINS: { platform: Platform; label: string; color: string }[] = [
  { platform: "twitch", label: "Log in with Twitch", color: "#9146ff" },
  { platform: "kick", label: "Log in with Kick", color: "#1f8b0f" },
  { platform: "youtube", label: "Log in with YouTube", color: "#e62117" },
];

/** A login button for every platform this server has set up. Moderators come back to the queue instead of the dashboard. */
export function LoginButtons({ features, moderator = false }: { features: ServerFeatures; moderator?: boolean }) {
  return LOGINS.filter(({ platform }) => features.logins[platform]).map(({ platform, label, color }) => (
    <a
      key={platform}
      className="button login"
      href={`/auth/${platform}${moderator ? "?as=mod" : ""}`}
      style={{ background: color }}
    >
      {label}
    </a>
  ));
}
