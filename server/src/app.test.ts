import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { request as httpRequest } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { decodeCommandResult, decodeServerEvent, decodeSessionList, decodeWorkspace } from "@nook/contract";
import { startNook, type Nook } from "./app.ts";

const TOKEN = "test-token-0123456789";

interface Reply { readonly status: number; readonly headers: Record<string, string | string[] | undefined>; readonly body: string }

let dir: string;
let nook: Nook;
let origin: string;
let cookie: string;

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
  dir = await mkdtemp(join(tmpdir(), "nook-test-"));
  const web = join(dir, "web");
  await mkdir(join(web, "assets"), { recursive: true });
  await writeFile(join(web, "index.html"), "<!doctype html><title>nook</title>");
  await writeFile(join(web, "assets", "app-abc.js"), "console.log(1)");
  await writeFile(join(dir, "secret.txt"), "outside the web root");
  const folder = join(dir, "traveling");
  await mkdir(folder);
  nook = await startNook({ folder, port: 0, token: TOKEN, webRoot: web, configFolder: join(dir, "claude") });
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
  it("answers commands that need claude with their issue", async () => {
    const reply = await command({ type: "session.create", text: "hi" });
    expect(decodeCommandResult(JSON.parse(reply.body))).toEqual({ ok: false, error: "starting a chat arrives with #6" });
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
