export interface LinkPreview {
  title: string;
  description: string;
  /** The page's own address, absolute. */
  url: string;
  /** Absolute, because Discord, X and the rest do not resolve relative links. */
  image: string;
}

/**
 * Gives a built page its title and the card that Discord, X and search engines show for its link.
 * Done on the server because those readers do not run the web app. Values may be untrusted text.
 */
export function withLinkPreview(html: string, { title, description, url, image }: LinkPreview): string {
  const tags = [
    `<title>${escapeHtml(title)}</title>`,
    `<link rel="canonical" href="${escapeHtml(url)}" />`,
    `<meta name="description" content="${escapeHtml(description)}" />`,
    ...Object.entries({
      "og:type": "website",
      "og:site_name": "ChatSwarm",
      "og:title": title,
      "og:description": description,
      "og:url": url,
      "og:image": image,
      "og:image:width": "1200",
      "og:image:height": "630",
    }).map(([property, content]) => `<meta property="${property}" content="${escapeHtml(content)}" />`),
    `<meta name="twitter:card" content="summary_large_image" />`,
  ].join("\n    ");
  // A function, so a "$" in a name is not read as a replacement pattern.
  return html.replace(/<title>.*?<\/title>/s, () => tags);
}

export function escapeHtml(text: string): string {
  return text.replace(/[&<>"]/g, (char) => `&#${char.charCodeAt(0)};`);
}
