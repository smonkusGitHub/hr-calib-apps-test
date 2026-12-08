import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import type { Plugin } from "vite";

/**
 * Puck's stylesheet starts with `@import "https://rsms.me/inter/inter.css"`. The production
 * Content-Security-Policy (style-src 'self' + Google Fonts) blocks that import, which made the
 * About editor's lazy CSS chunk fail to load ("Unable to preload CSS") so Edit page never opened.
 * Drop third-party @imports from dependency CSS instead of weakening the CSP; the app's own fonts apply.
 */
export function stripRemoteCssImports(): Plugin {
  return {
    name: "strip-remote-css-imports",
    enforce: "pre",
    transform(code, id) {
      if (!id.includes("node_modules") || !/\.css($|\?)/.test(id)) return null;
      const stripped = code.replace(/@import\s+(?:url\()?["']?https?:\/\/[^"')\s]+["']?\)?[^;]*;/g, "");
      return stripped === code ? null : { code: stripped, map: null };
    },
  };
}

// Dedicated ports so CalibrationApp never collides with Chartzee (usually :5173 / :8000).
export const CALIBRATION_UI_PORT = 5180;
export const CALIBRATION_API_PORT = 8010;

export default defineConfig({
  plugins: [stripRemoteCssImports(), react()],
  server: {
    host: "127.0.0.1",
    port: CALIBRATION_UI_PORT,
    strictPort: true,
    proxy: {
      "/api": `http://127.0.0.1:${CALIBRATION_API_PORT}`,
    },
  },
  test: {
    include: ["src/**/*.test.{ts,tsx}"],
    environment: "jsdom",
    setupFiles: ["./src/testing/browserSetup.ts"],
    onConsoleLog(log) {
      // jsdom 25 cannot parse Puck's CSS @layer rules; layout is checked in Chromium.
      if (log.includes("Could not parse CSS stylesheet")) return false;
    },
  },
});
