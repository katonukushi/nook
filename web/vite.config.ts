import { defineConfig } from "vitest/config";
import preact from "@preact/preset-vite";

// Which back end the build talks to comes from VITE_NOOK_BACKEND, set by the
// npm scripts in package.json (`mock` for dev and the Cloudflare preview).
export default defineConfig({
  plugins: [preact()],
  test: {
    environment: "jsdom",
    setupFiles: ["src/testSetup.ts"],
    css: true, // tokens.test.ts reads the stylesheets
    include: ["src/**/*.test.ts", "src/**/*.test.tsx"],
  },
});
