import { appendFile, mkdtemp, mkdir, realpath, rm, writeFile } from "node:fs/promises";
import { request as httpRequest } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  decodeAllWorkspaces, decodeServerEvent, decodeSessionDetail, decodeSessionList, decodeWorkspace, decodeWorkspaceContext, parseSessionId, type ServerEvent,
} from "@nook/contract";
import { startNook, type Nook } from "./app.ts";
import { encodeProjectFolder } from "./sessions/store.ts";

const TOKEN = "test-token-0123456789";

interface Reply { readonly status: number; readonly headers: Record<string, string | string[] | undefined>; readonly body: string }

let dir: string;
let nook: Nook;
let origin: string;
let cookie: string;
let folder: string;
let configFolder: string;

/** Raw HTTP, because fetch refuses to set Host and Origin the way an attacker could. */
function call(path: string, options: { method?: string; headers?: Record<string, string>; body?: string } = {}): Promise<Reply> {
  return new Promise((resolve, reject) => {
    const req = httpRequest({ host: "127.0.0.1", port: nook.port, path, method: options.method ?? "GET", headers: options.headers ?? {} }, (res) => {
      let body = "";
      res.setEncoding("utf8");
      res.on("data", (chunk: string) => { body += chunk; });
      res.on("end", () => { resolve({ status: res.statusCode ?? 0, headers: res.headers, body }); });
    });
    req.on("error", reject);
    if (options.body !== undefined) req.write(options.body);
    req.end();
  });
}

const signedIn = (extra: Record<string, string> = {}): Record<string, string> => ({ cookie, ...extra });
beforeAll(async () => {
  // Resolved like the CLI does: on macOS the temp folder is behind a symlink.
  dir = await realpath(await mkdtemp(join(tmpdir(), "nook-test-")));
  const web = join(dir, "web");
  await mkdir(join(web, "assets"), { recursive: true });
  await writeFile(join(web, "index.html"), "<!doctype html><title>nook</title>");
  await writeFile(join(web, "assets", "app-abc.js"), "console.log(1)");
  await writeFile(join(dir, "secret.txt"), "outside the web root");
  folder = join(dir, "traveling");
  await mkdir(folder);
  configFolder = join(dir, "claude");
  await mkdir(join(configFolder, "projects", encodeProjectFolder(folder)), { recursive: true });
  nook = await startNook({
    folder, port: 0, token: TOKEN, webRoot: web, configFolder, dataFolder: join(dir, "nook-data"),
  });
  origin = `http://127.0.0.1:${String(nook.port)}`;
  cookie = `nook_${String(nook.port)}=${TOKEN}`;
});

afterAll(async () => {
  await nook.close();
  await rm(dir, { recursive: true, force: true });
});

describe("launch link (#8)", () => {
  it("prints a link on 127.0.0.1 with the token", () => {
    expect(nook.url).toBe(`${origin}/?token=${TOKEN}`);
  });
  it("swaps a valid token for a strict cookie and a clean URL", async () => {
    const reply = await call(`/?token=${TOKEN}`);
    expect(reply.status).toBe(303);
    expect(reply.headers["location"]).toBe("/");
    expect(reply.headers["set-cookie"]?.[0]).toBe(`${cookie}; Path=/; HttpOnly; SameSite=Strict`);
    expect(reply.headers["referrer-policy"]).toBe("no-referrer");
  });
  it("rejects a wrong token", async () => {
    expect((await call("/?token=guess")).status).toBe(403);
  });
});

describe("requests nook must refuse (#8)", () => {
  it("without the cookie, for pages and the API", async () => {
    expect((await call("/")).status).toBe(401);
    expect((await call("/api/workspace")).status).toBe(401);
    expect((await call("/api/workspace", { headers: { cookie: `nook_${String(nook.port)}=wrong-token-0123456789` } })).status).toBe(401);
  });
  it("with a foreign Host header (DNS rebinding)", async () => {
    expect((await call("/api/workspace", { headers: signedIn({ host: `evil.example:${String(nook.port)}` }) })).status).toBe(403);
  });
  it("everything but reading: nook has no commands", async () => {
    for (const method of ["POST", "PUT", "PATCH", "DELETE"]) {
      const reply = await call("/api/sessions", { method, headers: signedIn({ origin, "content-type": "application/json" }), body: "{}" });
      expect([method, reply.status, reply.headers["allow"]]).toEqual([method, 405, "GET, HEAD"]);
    }
  });
  it("files outside the front end", async () => {
    expect((await call("/../secret.txt", { headers: signedIn() })).status).toBe(404);
    expect((await call("/%2e%2e/secret.txt", { headers: signedIn() })).status).toBe(404);
  });
});

describe("the API speaks the contract", () => {
  it("describes the workspace", async () => {
    const reply = await call("/api/workspace", { headers: signedIn() });
    const workspace = decodeWorkspace(JSON.parse(reply.body));
    expect(workspace.name).toBe("traveling");
  });
  it("lists no sessions for a folder Claude Code has never seen", async () => {
    expect(decodeSessionList(JSON.parse((await call("/api/sessions", { headers: signedIn() })).body))).toEqual([]);
  });
  it("describes what Claude reads, without the cookie nothing", async () => {
    expect((await call("/api/context")).status).toBe(401);
    expect((await call("/api/workspaces")).status).toBe(401);
    expect(decodeAllWorkspaces(JSON.parse((await call("/api/workspaces", { headers: signedIn() })).body)).hints).toEqual([]);
    const context = decodeWorkspaceContext(JSON.parse((await call("/api/context", { headers: signedIn() })).body));
    expect(context.sessions).toBe(0);
    expect(context.check).toBeNull();
  });
  it("answers 404 for unknown or malformed session ids", async () => {
    expect((await call("/api/sessions/3b9e2f1a-7c4d-4e8b-9a6f-1d2c3e4f5a6b", { headers: signedIn() })).status).toBe(404);
    expect((await call("/api/sessions/..%2F..%2Fsecret", { headers: signedIn() })).status).toBe(404);
  });
});

describe("the front end", () => {
  it("serves index.html with a strict content policy", async () => {
    const reply = await call("/", { headers: signedIn() });
    expect(reply.status).toBe(200);
    expect(reply.body).toContain("<title>nook</title>");
    expect(reply.headers["content-security-policy"]).toContain("frame-ancestors 'none'");
    expect(reply.headers["cache-control"]).toBe("no-store");
  });
  it("caches fingerprinted assets for good", async () => {
    const reply = await call("/assets/app-abc.js", { headers: signedIn() });
    expect(reply.headers["content-type"]).toBe("text/javascript; charset=utf-8");
    expect(reply.headers["cache-control"]).toContain("immutable");
  });
});

/** Listens to the event stream; every event is decoded with the contract, like the front end does. */
function listen(): { readonly events: ServerEvent[]; until(match: (event: ServerEvent) => boolean, ms?: number): Promise<ServerEvent>; close(): void } {
  const events: ServerEvent[] = [];
  const waiting = new Set<() => void>();
  const req = httpRequest({ host: "127.0.0.1", port: nook.port, path: "/api/events", headers: signedIn() }, (res) => {
    let buffer = "";
    res.setEncoding("utf8");
    res.on("data", (chunk: string) => {
      buffer += chunk;
      const frames = buffer.split("\n\n");
      buffer = frames.pop() ?? "";
      for (const frame of frames) {
        if (!frame.startsWith("data: ")) continue;
        events.push(decodeServerEvent(JSON.parse(frame.slice("data: ".length))));
        for (const wake of waiting) wake();
      }
    });
  });
  req.on("error", () => { /* closed by the test */ });
  req.end();
  return {
    events,
    until(match, ms = 5000) {
      return new Promise((resolve, reject) => {
        const check = (): void => {
          const found = events.find(match);
          if (found === undefined) return;
          waiting.delete(check);
          clearTimeout(timer);
          resolve(found);
        };
        const timer = setTimeout(() => { waiting.delete(check); reject(new Error(`no matching event in ${String(ms)} ms`)); }, ms);
        waiting.add(check);
        check();
      });
    },
    close() { req.destroy(); },
  };
}

describe("the live view (#41)", () => {
  const id = parseSessionId("0d6c5a3e-1b2f-4c8d-9e7a-6f5b4c3d2e1a");
  const say = (uuid: string, parentUuid: string | null, text: string): string =>
    `${JSON.stringify({ type: "user", uuid, parentUuid, timestamp: new Date().toISOString(), message: { role: "user", content: text } })}\n`;

  it("tells the browser within about a second when a session appears and grows", async () => {
    const file = join(configFolder, "projects", encodeProjectFolder(folder), `${id}.jsonl`);
    const stream = listen();
    await new Promise((resolve) => setTimeout(resolve, 100));
    await writeFile(file, say("p1", null, "Plan Lisbon"));
    await stream.until((e) => e.type === "sessions.changed" && e.sessions.some((s) => s.id === id && s.title === "Plan Lisbon"), 2500);
    stream.events.length = 0;
    await appendFile(file, say("p2", "p1", "Add Sintra"));
    await stream.until((e) => e.type === "session.changed" && e.id === id, 2500);
    stream.close();
    const session = decodeSessionDetail(JSON.parse((await call(`/api/sessions/${id}`, { headers: signedIn() })).body));
    expect(session.messages.map((m) => (m.kind === "user" ? m.text : m.kind))).toEqual(["Plan Lisbon", "Add Sintra"]);
  });
});
