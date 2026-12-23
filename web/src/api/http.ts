/**
 * HTTP adapter: reads from the local nook server (docs/api.md).
 * Every response is decoded before it reaches the app.
 */
import {
  decodeAllWorkspaces, decodeNookSettings, decodeSearchHits, decodeServerEvent, decodeSessionDetail, decodeSessionList, decodeWorkspace, decodeWorkspaceContext, type NookApi,
} from "@nook/contract";

export function createHttpApi(baseUrl: string): NookApi {
  const url = (path: string): string => new URL(path, baseUrl).toString();
  const read = async (path: string): Promise<unknown> => {
    const response = await fetch(url(path));
    if (response.status === 401) throw new Error("this tab is not signed in. Open the link that nook printed in the terminal.");
    if (!response.ok) throw new Error(`${path}: HTTP ${String(response.status)}`);
    const data: unknown = await response.json();
    return data;
  };

  return {
    async getWorkspace() { return decodeWorkspace(await read("/api/workspace")); },
    async listSessions() { return decodeSessionList(await read("/api/sessions")); },
    async getSession(id) { return decodeSessionDetail(await read(`/api/sessions/${encodeURIComponent(id)}`)); },
    async getContext() { return decodeWorkspaceContext(await read("/api/context")); },
    async getAllWorkspaces() { return decodeAllWorkspaces(await read("/api/workspaces")); },
    async getSettings() { return decodeNookSettings(await read("/api/settings")); },
    async search(query) { return decodeSearchHits(await read(`/api/search?q=${encodeURIComponent(query)}`)); },
    subscribe(listener, onReconnect) {
      const source = new EventSource(url("/api/events"));
      let lost = false;
      source.onmessage = (message: MessageEvent<string>) => {
        const raw: unknown = JSON.parse(message.data);
        listener(decodeServerEvent(raw));
      };
      // The browser reconnects by itself, but events in between are gone.
      source.onerror = () => { lost = true; };
      source.onopen = () => {
        if (lost) onReconnect?.();
        lost = false;
      };
      return () => { source.close(); };
    },
  };
}
