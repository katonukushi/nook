/**
 * The back end a build talks to. Chosen explicitly at build time through
 * VITE_NOOK_BACKEND, never by a silent default:
 * - "mock": sample data in the browser (dev server, Cloudflare preview);
 * - "server": the nook server that served the page.
 */
export type Backend = "mock" | "server";

const BACKENDS: readonly Backend[] = ["mock", "server"];

function isBackend(value: string | undefined): value is Backend {
  return BACKENDS.some((backend) => backend === value);
}

export function readBackend(value: string | undefined): Backend {
  if (isBackend(value)) return value;
  throw new Error(
    `VITE_NOOK_BACKEND must be "mock" or "server", got ${value === undefined ? "nothing" : JSON.stringify(value)}. ` +
      "Build and start the front end through the npm scripts in web/package.json.",
  );
}
