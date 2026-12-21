/**
 * HTTP adapter: talks to the local nook server (issues #4–#6). Not used yet;
 * it exists so the contract is exercised end to end and the switch is one line.
 * Every response is decoded before it reaches the app.
 */
import type { Command, CommandResult, NookApi, ServerEvent, SessionDetail, SessionId, SessionSummary, Workspace } from "@nook/contract";
import { decodeCommandResult, decodeServerEvent, decodeSessionDetail, decodeSessionList, decodeWorkspace } from "@nook/contract";

async function readJson(response: Response): Promise<unknown> {
  if (!response.ok) throw new Error(`${response.url}: HTTP ${String(response.status)}`);
  const data: unknown = await response.json();
  return data;
}

export function createHttpApi(baseUrl: string): NookApi {
  const url = (path: string): string => new URL(path, baseUrl).toString();

  return {
    async getWorkspace(): Promise<Workspace> {
      return decodeWorkspace(await readJson(await fetch(url("/api/workspace"))));
    },
    async listSessions(): Promise<readonly SessionSummary[]> {
      return decodeSessionList(await readJson(await fetch(url("/api/sessions"))));
    },
    async getSession(id: SessionId): Promise<SessionDetail> {
      return decodeSessionDetail(await readJson(await fetch(url(`/api/sessions/${encodeURIComponent(id)}`))));
    },
    async send(command: Command): Promise<CommandResult> {
      const response = await fetch(url("/api/commands"), {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(command),
      });
      return decodeCommandResult(await readJson(response));
    },
    subscribe(listener: (event: ServerEvent) => void): () => void {
      const source = new EventSource(url("/api/events"));
      source.onmessage = (message: MessageEvent<string>) => {
        const raw: unknown = JSON.parse(message.data);
        listener(decodeServerEvent(raw));
      };
      return () => { source.close(); };
    },
  };
}
