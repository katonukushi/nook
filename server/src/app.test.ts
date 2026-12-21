import { mkdtemp, mkdir, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { request as httpRequest } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  decodeCommandResult, decodeServerEvent, decodeSessionDetail, decodeSessionList, decodeWorkspace, parseSessionId,
  type ServerEvent, type SessionDetail,
} from "@nook/contract";
import { startNook, type Nook } from "./app.ts";

const TOKEN = "test-token-0123456789";

interface Reply { readonly status: number; readonly headers: Record<string, string | string[] | undefined>; readonly body: string }

let dir: string;
let nook: Nook;
let origin: string;
let cookie: string;
let folder: string;

const FAKE_CLAUDE = fileURLToPath(new URL("./runs/fake-claude.ts", import.meta.url));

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
const command = (body: unknown, extra: Record<string, string> = {}): Promise<Reply> =>
  call("/api/commands", { method: "POST", headers: signedIn({ origin, "content-type": "application/json", ...extra }), body: JSON.stringify(body) });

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
  const configFolder = join(dir, "claude");
  nook = await startNook({
    folder, port: 0, token: TOKEN, webRoot: web, configFolder, dataFolder: join(dir, "nook-data"),
    claude: { command: process.execPath, args: [FAKE_CLAUDE], env: { ...process.env, CLAUDE_CONFIG_DIR: configFolder } },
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
  it("commands from another origin, or with no origin", async () => {
    expect((await command({ type: "dictation.start" }, { origin: "http://127.0.0.1:9999" })).status).toBe(403);
    expect((await command({ type: "dictation.start" }, { origin: "https://evil.example" })).status).toBe(403);
    const noOrigin = await call("/api/commands", { method: "POST", headers: signedIn({ "content-type": "application/json" }), body: "{}" });
    expect(noOrigin.status).toBe(403);
  });
  it("commands that are not JSON, so a plain form cannot send one", async () => {
    expect((await command({ type: "dictation.start" }, { "content-type": "text/plain" })).status).toBe(415);
  });
  it("commands the contract does not know", async () => {
    const reply = await command({ type: "shell.run", command: "rm -rf ~" });
    expect(reply.status).toBe(400);
    const result = decodeCommandResult(JSON.parse(reply.body));
    expect(result.ok ? "" : result.error).toContain("command.type");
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
    expect(workspace.model.approval).toBe("ask");
  });
  it("lists no sessions for a folder Claude Code has never seen", async () => {
    expect(decodeSessionList(JSON.parse((await call("/api/sessions", { headers: signedIn() })).body))).toEqual([]);
  });
  it("answers commands that are not built yet with their issue", async () => {
    const reply = await command({ type: "message.queue", sessionId: "3b9e2f1a-7c4d-4e8b-9a6f-1d2c3e4f5a6b", text: "hi" });
    expect(decodeCommandResult(JSON.parse(reply.body))).toEqual({ ok: false, error: "the queue arrives with #19" });
  });
  it("streams a model change as a workspace event", async () => {
    const events = await new Promise<string>((resolve, reject) => {
      const req = httpRequest({ host: "127.0.0.1", port: nook.port, path: "/api/events", headers: signedIn() }, (res) => {
        expect(res.headers["content-type"]).toBe("text/event-stream");
        let text = "";
        res.setEncoding("utf8");
        res.on("data", (chunk: string) => {
          text += chunk;
          if (text.includes("data: ")) { req.destroy(); resolve(text); }
        });
        command({ type: "model.change", choice: { model: "haiku-5.5", effort: "low", approval: "auto" } })
          .then((reply) => { expect(decodeCommandResult(JSON.parse(reply.body))).toEqual({ ok: true }); }, reject);
      });
      req.on("error", reject);
      req.end();
    });
    const line = events.split("\n").find((l) => l.startsWith("data: ")) ?? "";
    const event = decodeServerEvent(JSON.parse(line.slice("data: ".length)));
    expect(event.type === "workspace.changed" && event.workspace.model.model).toBe("haiku-5.5");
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

const sessionOf = (event: ServerEvent): SessionDetail | null => (event.type === "session.changed" ? event.session : null);
const idle = (id: string) => (event: ServerEvent): boolean => {
  const s = sessionOf(event);
  return s?.summary.id === id && s.run.kind === "idle";
};
const fetchSession = async (id: string): Promise<SessionDetail> =>
  decodeSessionDetail(JSON.parse((await call(`/api/sessions/${id}`, { headers: signedIn() })).body));
const shown = (session: SessionDetail): string[] =>
  session.messages.map((m) => (m.kind === "user" || m.kind === "assistant" ? `${m.kind}: ${m.text}` : m.kind));

describe("chats run claude (#6)", () => {
  const id = parseSessionId("0d6c5a3e-1b2f-4c8d-9e7a-6f5b4c3d2e1a");

  it("starts a new chat with the id the front end chose, streams the reply and lists the chat", async () => {
    const stream = listen();
    const ok = decodeCommandResult(JSON.parse((await command({ type: "session.create", sessionId: id, text: "Plan Lisbon" })).body));
    expect(ok).toEqual({ ok: true });
    await stream.until((e) => e.type === "sessions.changed" && e.sessions.some((s) => s.id === id && s.state === "active"));
    const delta = await stream.until((e) => e.type === "session.reply" && e.sessionId === id);
    expect(delta.type === "session.reply" && delta.message.streaming).toBe(true);
    await stream.until(idle(id));
    await stream.until((e) => e.type === "sessions.changed" && e.sessions.some((s) => s.id === id && s.state === "inactive"));
    stream.close();
    const session = await fetchSession(id);
    expect(shown(session)).toEqual(["user: Plan Lisbon", "assistant: You said: Plan Lisbon"]);
    expect(session.summary.title).toBe("Plan Lisbon");
  });

  it("refuses to create a chat whose id exists", async () => {
    const reply = decodeCommandResult(JSON.parse((await command({ type: "session.create", sessionId: id, text: "again" })).body));
    expect(reply.ok).toBe(false);
  });

  it("resumes the chat with the next message", async () => {
    const stream = listen();
    await command({ type: "message.send", sessionId: id, text: "Add Sintra" });
    await stream.until((e) => sessionOf(e)?.run.kind === "running");
    await stream.until(idle(id));
    stream.close();
    const session = await fetchSession(id);
    expect(shown(session).slice(-2)).toEqual(["user: Add Sintra", "assistant: You said: Add Sintra"]);
  });

  it("shows an approval card, and Claude Code waits until it is allowed", async () => {
    const stream = listen();
    await command({ type: "message.send", sessionId: id, text: "please approve this" });
    const asked = await stream.until((e) => sessionOf(e)?.messages.at(-1)?.kind === "approval");
    const card = sessionOf(asked)?.messages.at(-1);
    expect(card).toMatchObject({ kind: "approval", title: "Write a file", detail: "approved.txt" });
    if (card?.kind !== "approval") throw new Error("no card");
    const wrong = decodeCommandResult(JSON.parse((await command({ type: "approval.answer", sessionId: id, approvalId: "approval-other", allow: true })).body));
    expect(wrong.ok).toBe(false);
    await command({ type: "approval.answer", sessionId: id, approvalId: card.id, allow: true });
    await stream.until(idle(id));
    stream.close();
    expect(await readFile(join(folder, "approved.txt"), "utf8")).toBe("yes");
    expect(shown(await fetchSession(id)).at(-1)).toBe("assistant: Wrote approved.txt.");
  });

  it("tells Claude Code when the user denies", async () => {
    const stream = listen();
    await command({ type: "message.send", sessionId: id, text: "approve once more" });
    const asked = await stream.until((e) => sessionOf(e)?.messages.at(-1)?.kind === "approval");
    const card = sessionOf(asked)?.messages.at(-1);
    if (card?.kind !== "approval") throw new Error("no card");
    await command({ type: "approval.answer", sessionId: id, approvalId: card.id, allow: false });
    await stream.until(idle(id));
    stream.close();
    expect(shown(await fetchSession(id)).at(-1)).toBe("assistant: Not allowed, so I left it.");
  });

  it("stops a reply, keeps what was written and hides Claude Code's marker", async () => {
    const stream = listen();
    await command({ type: "message.send", sessionId: id, text: "count slow" });
    await stream.until((e) => e.type === "session.reply" && e.sessionId === id && e.message.text.length > 20);
    expect(decodeCommandResult(JSON.parse((await command({ type: "message.send", sessionId: id, text: "too early" })).body)).ok).toBe(false);
    await command({ type: "run.stop", sessionId: id });
    await stream.until(idle(id));
    stream.close();
    const session = await fetchSession(id);
    expect(session.summary.state).toBe("inactive");
    const last = session.messages.at(-1);
    expect(last?.kind === "assistant" && last.text.startsWith("1 2 3") && !last.text.includes("200")).toBe(true);
    expect(JSON.stringify(session.messages)).not.toContain("interrupted");
  });

  it("shows why a run failed and marks the chat", async () => {
    const stream = listen();
    await command({ type: "message.send", sessionId: id, text: "crash now" });
    await stream.until(idle(id));
    stream.close();
    const session = await fetchSession(id);
    expect(session.summary.state).toBe("error");
    expect(session.messages.at(-1)).toMatchObject({ kind: "error", title: "Claude Code stopped before finishing", detail: "fake-claude: boom" });
    const list = decodeSessionList(JSON.parse((await call("/api/sessions", { headers: signedIn() })).body));
    expect(list.find((s) => s.id === id)?.state).toBe("error");
  });
});
