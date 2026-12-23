/**
 * The nook server for one workspace folder (#4): the front end, the read-only API from
 * @nook/contract (docs/api.md) and the event stream, on 127.0.0.1 only.
 * It answers GET requests and nothing else: nook never starts `claude` and changes nothing.
 */
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { isSessionId, type ServerEvent } from "@nook/contract";
import { createEverywhere } from "./context/everywhere.ts";
import { findFiles } from "./context/files.ts";
import { describeContext } from "./context/report.ts";
import { startLive } from "./live.ts";
import { createGate } from "./security.ts";
import { createRegistry } from "./sessions/registry.ts";
import { cleanup, describeSettings } from "./settings.ts";
import { encodeProjectFolder } from "./sessions/store.ts";
import { createWorkspaceStore } from "./sessions/workspaceStore.ts";
import { readStatic } from "./static.ts";
import { describeWorkspace, displayPath } from "./workspace.ts";

export interface NookOptions {
  /** Absolute, resolved path of the workspace folder. */
  readonly folder: string;
  /** 0 picks a free port. */
  readonly port: number;
  readonly token: string;
  /** Folder with the front end built for the server. */
  readonly webRoot: string;
  /** Claude Code's config folder, which holds the session files (`~/.claude`). */
  readonly configFolder: string;
  /** nook's own data folder for the session backup and its index (#11), or null for none. */
  readonly dataFolder: string | null;
}

export interface Nook {
  readonly port: number;
  /** The launch link with the token: print it, never log it anywhere else. */
  readonly url: string;
  close(): Promise<void>;
}

const SECURITY_HEADERS: Readonly<Record<string, string>> = {
  "content-security-policy":
    "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
  "cross-origin-resource-policy": "same-origin",
};

function send(response: ServerResponse, status: number, type: string, body: string | Buffer, headers: Record<string, string> = {}): void {
  response.writeHead(status, { ...SECURITY_HEADERS, "content-type": type, "cache-control": "no-store", ...headers });
  response.end(body);
}

function sendJson(response: ServerResponse, status: number, value: unknown): void {
  send(response, status, "application/json", JSON.stringify(value));
}

export async function startNook(options: NookOptions): Promise<Nook> {
  const streams = new Set<ServerResponse>();
  const display = (path: string): string => {
    const inside = `${options.folder}/`;
    return path.startsWith(inside) ? path.slice(inside.length) : displayPath(path);
  };
  const store = createWorkspaceStore({
    folder: options.folder, display: displayPath, configFolder: options.configFolder, dataFolder: options.dataFolder,
    registry: createRegistry(options.configFolder, displayPath),
    cleanupDays: async () => (await cleanup({ folder: options.folder, configFolder: options.configFolder, display: displayPath })).days,
  });

  const everywhere = createEverywhere({ configFolder: options.configFolder, display: displayPath });

  const broadcast = (event: ServerEvent): void => {
    const frame = `data: ${JSON.stringify(event)}\n\n`;
    for (const stream of streams) stream.write(frame);
  };

  const server = createServer();
  try {
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(options.port, "127.0.0.1", () => { server.off("error", reject); resolve(); });
    });
  } catch (error) {
    await store.close();
    throw error;
  }
  const address = server.address();
  if (address === null || typeof address === "string") throw new Error("nook: no TCP address");
  const port = (address satisfies AddressInfo).port;
  const gate = createGate(options.token, port);
  // The first look backs up every transcript, even before a browser opens nook: nook can only keep what it has seen.
  const live = startLive({ store, broadcast, watched: () => streams.size > 0 });

  const handle = async (request: IncomingMessage, response: ServerResponse): Promise<void> => {
    if (!gate.hostAllowed(request)) {
      send(response, 403, "text/plain; charset=utf-8", "nook only answers on its own address.\n");
      return;
    }
    const url = new URL(request.url ?? "/", `http://127.0.0.1:${String(port)}`);

    const given = url.searchParams.get("token");
    if (given !== null) {
      if (request.method !== "GET" || !gate.tokenValid(given)) {
        send(response, 403, "text/plain; charset=utf-8", "This nook link is not valid. Use the link nook printed when it started.\n");
        return;
      }
      url.searchParams.delete("token");
      send(response, 303, "text/plain; charset=utf-8", "", { location: url.pathname + url.search, "set-cookie": gate.setCookie() });
      return;
    }

    if (!gate.signedIn(request)) {
      send(response, 401, "text/plain; charset=utf-8", "Open nook with the link it printed in the terminal.\n");
      return;
    }

    const path = url.pathname;
    if (request.method !== "GET" && request.method !== "HEAD") {
      send(response, 405, "text/plain; charset=utf-8", "method not allowed\n", { allow: "GET, HEAD" });
      return;
    }

    if (path === "/api/workspace") { sendJson(response, 200, describeWorkspace(options.folder)); return; }
    if (path === "/api/sessions") { sendJson(response, 200, await store.list()); return; }
    if (path.startsWith("/api/sessions/")) {
      const id = path.slice("/api/sessions/".length);
      const session = isSessionId(id) ? await store.read(id) : null;
      if (session === null) sendJson(response, 404, { error: "no such session in this workspace" });
      else sendJson(response, 200, session);
      return;
    }
    if (path === "/api/context") {
      const { folder, configFolder } = options;
      const [records, found] = await Promise.all([store.records(), findFiles({ folder, configFolder, encode: encodeProjectFolder })]);
      sendJson(response, 200, await describeContext({ folder, configFolder, records, found, display }));
      return;
    }
    if (path === "/api/workspaces") { sendJson(response, 200, await everywhere.read()); return; }
    if (path === "/api/search") { sendJson(response, 200, await store.search((url.searchParams.get("q") ?? "").slice(0, 200))); return; }
    if (path === "/api/settings") {
      const { folder, configFolder, dataFolder } = options;
      sendJson(response, 200, await describeSettings({ folder, configFolder, configured: (process.env["CLAUDE_CONFIG_DIR"] ?? "") !== "", dataFolder, store, display: displayPath }));
      return;
    }
    if (path === "/api/events") {
      response.writeHead(200, { ...SECURITY_HEADERS, "content-type": "text/event-stream", "cache-control": "no-store", connection: "keep-alive" });
      response.write(": nook\n\n");
      streams.add(response);
      request.on("close", () => { streams.delete(response); });
      return;
    }
    if (path.startsWith("/api/")) { sendJson(response, 404, { error: "not found" }); return; }

    const file = await readStatic(options.webRoot, path);
    if (file === null) {
      const missing = path === "/" ? "The front end is not built: run `npm run build -w @nook/web`.\n" : "not found\n";
      send(response, 404, "text/plain; charset=utf-8", missing);
      return;
    }
    send(response, 200, file.type, file.body, { "cache-control": file.immutable ? "public, max-age=31536000, immutable" : "no-store" });
  };

  server.on("request", (request: IncomingMessage, response: ServerResponse) => {
    handle(request, response).catch((error: unknown) => {
      console.error("nook:", error);
      if (!response.headersSent) sendJson(response, 500, { error: "internal error" });
      else response.end();
    });
  });

  // Keeps event streams open through proxies and idle timeouts.
  const ping = setInterval(() => { for (const stream of streams) stream.write(": ping\n\n"); }, 25_000);

  return {
    port,
    url: `http://127.0.0.1:${String(port)}/?token=${options.token}`,
    close: async () => {
      clearInterval(ping);
      for (const stream of streams) stream.end();
      await new Promise<void>((resolve, reject) => {
        server.close((error) => { if (error) reject(error); else resolve(); });
        server.closeAllConnections();
      });
      await live.stop();
      await store.close();
    },
  };
}
