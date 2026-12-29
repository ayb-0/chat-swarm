import { describe, expect, it } from "vitest";
import { withLinkPreview } from "../src/http/link-preview.js";

const page = (title: string) =>
  withLinkPreview("<head><title>ChatSwarm</title></head>", {
    title,
    description: "An idea",
    url: "https://chatswarm.app/twitch/me",
    image: "https://chatswarm.app/og.png",
  });

describe("withLinkPreview", () => {
  it("replaces the title and adds the card", () => {
    const html = page("Me's swarm");
    expect(html.match(/<title>/g)).toHaveLength(1);
    expect(html).toContain("<title>Me's swarm</title>");
    expect(html).toContain('<meta property="og:image" content="https://chatswarm.app/og.png" />');
  });

  it("keeps a streamer's name from breaking out of the tags", () => {
    const html = page('"><script>alert(1)</script> $&');
    expect(html).not.toContain("<script>");
    expect(html).toContain("$&#38;");
  });
});
