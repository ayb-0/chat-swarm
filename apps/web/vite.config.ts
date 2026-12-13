import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

/**
 * Three pages, one per entry. The server serves the build from apps/web/dist,
 * so there is a single port and no CORS to think about.
 */
export default defineConfig({
  plugins: [react()],
  build: {
    outDir: "dist",
    emptyOutDir: true,
    rollupOptions: {
      input: {
        index: "index.html",
        dashboard: "dashboard.html",
        moderate: "moderate.html",
        channel: "channel.html",
      },
    },
  },
});
