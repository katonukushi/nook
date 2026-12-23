/**
 * Which screen is showing, kept in the URL's hash: reload and the browser's back button work,
 * and the hash never reaches a server log.
 */
import { isSessionId, type SessionId } from "@nook/contract";

export const CONTEXT_TABS = ["instructions", "tools", "permissions", "workspaces"] as const;
export type ContextTab = (typeof CONTEXT_TABS)[number];

export type View =
  | { readonly kind: "session"; readonly id: SessionId }
  | { readonly kind: "context"; readonly tab: ContextTab }
  | { readonly kind: "settings" };

export function viewFromHash(hash: string): View | null {
  const [, kind, value = ""] = hash.replace(/^#/, "").split("/");
  if (kind === "session" && isSessionId(value)) return { kind, id: value };
  if (kind === "settings") return { kind };
  if (kind !== "context") return null;
  return { kind, tab: CONTEXT_TABS.find((tab) => tab === value) ?? "instructions" };
}

export function hashOf(view: View): string {
  switch (view.kind) {
    case "session": return `#/session/${view.id}`;
    case "context": return `#/context/${view.tab}`;
    case "settings": return "#/settings";
  }
}
