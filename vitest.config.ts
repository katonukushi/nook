import { defineConfig } from "vitest/config";

// One Vitest run over every workspace; each package keeps its own settings.
export default defineConfig({
  test: { projects: ["contract", "web", "server"] },
});
