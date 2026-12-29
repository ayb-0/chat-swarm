import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * The server package's folder. Found by walking up from this file, because
 * this code runs both from src/ (tests, dev) and bundled into dist/ (production).
 */
function serverRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  while (!existsSync(join(dir, "public", "overlay.html"))) {
    const parent = dirname(dir);
    if (parent === dir) throw new Error("Could not find the server's public folder");
    dir = parent;
  }
  return dir;
}

const root = serverRoot();
/** Static pages served as they are: overlay, privacy, terms and icons. */
export const PUBLIC_DIR = join(root, "public") + "/";
/** The built web app. */
export const WEB_BUILD = join(root, "..", "web", "dist") + "/";
