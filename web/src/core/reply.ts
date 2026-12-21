import type { AssistantMessage, SessionDetail } from "@nook/contract";

/** Applies a `session.reply` event: the streamed reply replaces its earlier version, or is appended. */
export function withReply(detail: SessionDetail, reply: AssistantMessage): SessionDetail {
  const at = detail.messages.findIndex((m) => m.id === reply.id);
  const messages = at === -1 ? [...detail.messages, reply] : detail.messages.map((m, i) => (i === at ? reply : m));
  return { ...detail, messages };
}
