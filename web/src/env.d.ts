/// <reference types="vite/client" />

interface ImportMetaEnv {
  /**
   * Which back end the build talks to: "mock" or "server". Set by the npm scripts
   * in web/package.json and checked at startup by `readBackend`; typed as a plain
   * string because nothing guarantees its value until that check.
   */
  readonly VITE_NOOK_BACKEND?: string;
  /** Optional: a nook server on another origin, for a dev build. Default: the page's own origin. */
  readonly VITE_NOOK_API_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
