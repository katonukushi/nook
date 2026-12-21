/**
 * Keeps other websites from driving nook (#8). A page open in any tab can send
 * requests to 127.0.0.1, so every request has to prove it comes from the nook
 * tab itself:
 *
 * - Host must be nook's own address, which stops DNS rebinding.
 * - The launch link carries a random token; nook swaps it for an HttpOnly,
 *   SameSite=Strict cookie and redirects to a clean URL.
 * - Requests that change something must also carry nook's own Origin.
 */
import { randomBytes, timingSafeEqual } from "node:crypto";
import type { IncomingMessage } from "node:http";

export function newToken(): string {
  return randomBytes(32).toString("base64url");
}

function sameSecret(given: string, expected: string): boolean {
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export interface Gate {
  /** Cookie name: cookies are shared across ports, so each nook port gets its own. */
  readonly cookie: string;
  hostAllowed(request: IncomingMessage): boolean;
  tokenValid(token: string): boolean;
  signedIn(request: IncomingMessage): boolean;
  originAllowed(request: IncomingMessage): boolean;
  setCookie(): string;
}

export function createGate(token: string, port: number): Gate {
  const hosts = new Set([`127.0.0.1:${String(port)}`, `localhost:${String(port)}`]);
  const origins = new Set([...hosts].map((host) => `http://${host}`));
  const cookie = `nook_${String(port)}`;

  return {
    cookie,
    hostAllowed: (request) => hosts.has(request.headers.host ?? ""),
    tokenValid: (given) => sameSecret(given, token),
    signedIn(request) {
      for (const part of (request.headers.cookie ?? "").split(";")) {
        const [name, ...value] = part.trim().split("=");
        if (name === cookie && sameSecret(value.join("="), token)) return true;
      }
      return false;
    },
    originAllowed: (request) => origins.has(request.headers.origin ?? ""),
    setCookie: () => `${cookie}=${token}; Path=/; HttpOnly; SameSite=Strict`,
  };
}
