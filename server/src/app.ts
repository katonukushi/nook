/**
 * The nook server for one workspace folder (#4): the front end, the API from
 * @nook/contract (docs/api.md) and the event stream, on 127.0.0.1 only.
 * Chats run the unmodified `claude` (#6, docs/headless.md); commands that are not
 * built yet answer with an error naming their issue.
 */
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import {
  decodeCommand, DecodeError, isSessionId,
  type Command, type CommandResult, type ModelChoice, type ServerEvent, type SessionDetail, type SessionId,
} from "@nook/contract";
import { createRunner } from "./runs/runner.ts";
import type { ClaudeCommand } from "./runs/turn.ts";
import { createGate } from "./security.ts";
import { createSessionStore } from "./sessions/store.ts";
import { readStatic } from "./static.ts";
import { DEFAULT_MODEL, describeWorkspace, displayPath } from "./workspace.ts";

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
  /** How to start Claude Code: `claude` itself, or a stand-in for tests. */
  readonly claude: ClaudeCommand;
}

export interface Nook {
  readonly port: number;
  /** The launch link with the token: print it, never log it anywhere else. */
  readonly url: string;
  close(): Promise<void>;
}

const MAX_BODY = 1 << 20;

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

async function readBody(request: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    if (!(chunk instanceof Buffer)) throw new Error("unexpected body chunk");
    size += chunk.length;
    if (size > MAX_BODY) throw new RangeError("body too large");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

type Built = "model.change" | "session.create" | "message.send" | "run.stop" | "approval.answer";

const NOT_YET: Readonly<Record<Exclude<Command["type"], Built>, string>> = {
  "message.queue": "the queue arrives with #19",
  "queue.sendNow": "the queue arrives with #19",
  "queue.drop": "the queue arrives with #19",
  "session.restore": "restoring arrives with #17",
  "dictation.start": "dictation arrives with #20",
  "dictation.stop": "dictation arrives with #20",
  "actions.open": "the + menu is not defined yet",
  "settings.open": "settings are not defined yet",
};

export async function startNook(options: NookOptions): Promise<Nook> {
  let model: ModelChoice = DEFAULT_MODEL;
  const streams = new Set<ServerResponse>();
  const sessions = createSessionStore({ folder: options.folder, displayPath: displayPath(options.folder), configFolder: options.configFolder, dataFolder: options.dataFolder });

  const broadcast = (event: ServerEvent): void => {
    const frame = `data: ${JSON.stringify(event)}\n\n`;
    for (const stream of streams) stream.write(frame);
  };

  const detail = async (id: SessionId): Promise<SessionDetail | null> =>
    runner.overlay(id, await sessions.read(id), sessions.resumeCommand(id));
  const list = async (): Promise<ReturnType<typeof runner.overlayList>> => runner.overlayList(await sessions.list());
  const report = (task: Promise<void>): void => { task.catch((error: unknown) => { console.error("nook:", error); }); };

  const runner = createRunner({
    folder: options.folder,
    claude: options.claude,
    hooks: {
      changed: (id) => { report(detail(id).then((session) => { if (session !== null) broadcast({ type: "session.changed", session }); })); },
      listChanged: () => { report(list().then((all) => { broadcast({ type: "sessions.changed", sessions: all }); })); },
      reply: (sessionId, message) => { broadcast({ type: "session.reply", sessionId, message }); },
    },
  });

  const run = async (command: Command): Promise<CommandResult> => {
    switch (command.type) {
      case "model.change":
        model = command.choice;
        broadcast({ type: "workspace.changed", workspace: describeWorkspace(options.folder, model) });
        return { ok: true };
      case "session.create":
        if (runner.running(command.sessionId) || await sessions.read(command.sessionId) !== null) {
          return { ok: false, error: "A chat with this id exists already." };
        }
        return runner.start(command.sessionId, command.text, false, model);
      case "message.send":
        if (!runner.running(command.sessionId) && await sessions.read(command.sessionId) === null) {
          return { ok: false, error: "There is no such chat in this workspace." };
        }
        return runner.start(command.sessionId, command.text, true, model);
      case "run.stop": return runner.stop(command.sessionId);
      case "approval.answer": return runner.answer(command.sessionId, command.approvalId, command.allow);
      case "message.queue": case "queue.sendNow": case "queue.drop": case "session.restore":
      case "dictation.start": case "dictation.stop": case "actions.open": case "settings.open":
        return { ok: false, error: NOT_YET[command.type] };
    }
  };

  const server = createServer();
  try {
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(options.port, "127.0.0.1", () => { server.off("error", reject); resolve(); });
    });
  } catch (error) {
    sessions.close();
    throw error;
  }
  // Back up every transcript once at start, even before a browser opens nook: nook can only keep what it has seen.
  report(sessions.list().then(() => undefined));
  const address = server.address();
  if (address === null || typeof address === "string") throw new Error("nook: no TCP address");
  const port = (address satisfies AddressInfo).port;
  const gate = createGate(options.token, port);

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
    if (request.method === "POST") {
      if (!gate.originAllowed(request)) {
        sendJson(response, 403, { ok: false, error: "wrong origin" });
        return;
      }
      if (path !== "/api/commands") {
        sendJson(response, 404, { ok: false, error: "not found" });
        return;
      }
      if (!(request.headers["content-type"] ?? "").startsWith("application/json")) {
        sendJson(response, 415, { ok: false, error: "expected application/json" });
        return;
      }
      let command: Command;
      try {
        const raw: unknown = JSON.parse(await readBody(request));
        command = decodeCommand(raw);
      } catch (error) {
        const message = error instanceof DecodeError || error instanceof SyntaxError || error instanceof RangeError ? error.message : "bad request";
        sendJson(response, 400, { ok: false, error: message });
        return;
      }
      sendJson(response, 200, await run(command));
      return;
    }

    if (request.method !== "GET" && request.method !== "HEAD") {
      send(response, 405, "text/plain; charset=utf-8", "method not allowed\n", { allow: "GET, HEAD, POST" });
      return;
    }

    if (path === "/api/workspace") { sendJson(response, 200, describeWorkspace(options.folder, model)); return; }
    if (path === "/api/sessions") { sendJson(response, 200, await list()); return; }
    if (path.startsWith("/api/sessions/")) {
      const id = path.slice("/api/sessions/".length);
      const session = isSessionId(id) ? await detail(id) : null;
      if (session === null) sendJson(response, 404, { error: "no such session in this workspace" });
      else sendJson(response, 200, session);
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
    close: () => new Promise<void>((resolve, reject) => {
      clearInterval(ping);
      runner.stopAll();
      for (const stream of streams) stream.end();
      server.close((error) => { sessions.close(); if (error) reject(error); else resolve(); });
      server.closeAllConnections();
    }),
  };
}
