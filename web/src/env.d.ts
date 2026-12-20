/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** URL of the local nook server. Unset: use the mock back end. */
  readonly VITE_NOOK_API_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
