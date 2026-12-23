/**
 * Which sessions a `claude` process has open right now (#38, docs/registry.md).
 * Claude Code keeps one file per process, `<config>/sessions/<pid>.json`, and removes it
 * when the process ends normally. After a crash the file stays, so nook also checks the process.
 */
import { execFile } from "node:child_process";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { isSessionId, type ProcessStatus, type SessionId, type SessionProcess } from "@nook/contract";
import { count, isRecord, parseJson, text } from "../json.ts";

const run = promisify(execFile);

export interface Registry {
  /** Running sessions by id. */
  read(): Promise<ReadonlyMap<SessionId, SessionProcess>>;
}

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0); // Signal 0 only asks whether the process exists.
    return true;
  } catch (error) {
    return error instanceof Error && "code" in error && error.code === "EPERM";
  }
}

/** False only when the pid certainly belongs to another process now. */
async function sameProcess(pid: number, startedAt: string): Promise<boolean> {
  const registered = Date.parse(`${startedAt} UTC`);
  if (Number.isNaN(registered)) return true;
  try {
    const { stdout } = await run("ps", ["-o", "lstart=", "-p", String(pid)], { env: { ...process.env, TZ: "UTC", LC_ALL: "C" } });
    const actual = Date.parse(`${stdout.trim()} UTC`);
    return Number.isNaN(actual) || Math.abs(actual - registered) < 5000;
  } catch {
    return true;
  }
}

/** An impossible time becomes 1970 instead of an exception. */
function isoTime(ms: number): string {
  const date = new Date(ms);
  return (Number.isNaN(date.getTime()) ? new Date(0) : date).toISOString();
}

function statusOf(value: string | undefined): ProcessStatus {
  return value === "busy" || value === "waiting" || value === "idle" ? value : "unknown";
}

export function createRegistry(configFolder: string, display: (path: string) => string): Registry {
  const dir = join(configFolder, "sessions");
  /** Answers of `ps`, so it runs once per process and not on every look. */
  const checked = new Map<string, boolean>();
  return {
    async read() {
      const running = new Map<SessionId, SessionProcess>();
      let names: string[];
      try { names = await readdir(dir); } catch { return running; }
      for (const name of names) {
        if (!/^\d+\.json$/.test(name)) continue; // The .key files next to them are none of nook's business.
        let entry: unknown;
        try { entry = parseJson(await readFile(join(dir, name), "utf8")); } catch { continue; }
        if (!isRecord(entry)) continue;
        const id = text(entry, "sessionId") ?? "";
        const pid = count(entry, "pid");
        if (!isSessionId(id) || pid <= 0 || !alive(pid)) continue;
        const procStart = text(entry, "procStart") ?? "";
        const key = `${String(pid)} ${procStart}`;
        const same = checked.get(key) ?? await sameProcess(pid, procStart);
        checked.set(key, same);
        if (!same) continue;
        running.set(id, {
          pid,
          status: statusOf(text(entry, "status")),
          startedAt: isoTime(count(entry, "startedAt")),
          folder: display(text(entry, "cwd") ?? ""),
        });
      }
      return running;
    },
  };
}
