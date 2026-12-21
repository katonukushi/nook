import { describe, expect, it } from "vitest";
import { isSessionId, parseSessionId } from "./contract.ts";
import { DecodeError, decodeCommand, decodeCommandResult, decodeServerEvent, decodeSessionDetail, decodeSessionList, decodeWorkspace } from "./decode.ts";

describe("contract ids", () => {
  it("accepts UUID session ids and rejects others", () => {
    expect(isSessionId("7f3a91c2-4b6e-4d1a-9c3e-2f8b5a6d1e07")).toBe(true);
    expect(isSessionId("7f3a91c2")).toBe(false);
    expect(() => parseSessionId("nope")).toThrow(TypeError);
  });
});

describe("decoders reject bad data", () => {
  it("rejects a wrong session state", () => {
    expect(() => decodeSessionList([{ id: "7f3a91c2-4b6e-4d1a-9c3e-2f8b5a6d1e07", title: "x", state: "sleeping", updatedAt: "2026-12-20T00:00:00Z" }]))
      .toThrow(DecodeError);
  });
  it("rejects a malformed colour", () => {
    expect(() => decodeWorkspace({ name: "a", path: "b", color: "green", model: { model: "opus-5.5", effort: "high", approval: "auto" } }))
      .toThrow(DecodeError);
  });
  it("decodes command results", () => {
    expect(decodeCommandResult({ ok: true })).toEqual({ ok: true });
    expect(decodeCommandResult({ ok: false, error: "busy" })).toEqual({ ok: false, error: "busy" });
    expect(() => decodeCommandResult({ ok: "yes" })).toThrow(DecodeError);
  });
});

describe("command decoder", () => {
  const id = "7f3a91c2-4b6e-4d1a-9c3e-2f8b5a6d1e07";
  it("decodes every field it needs and drops the rest", () => {
    expect(decodeCommand({ type: "message.send", sessionId: id, text: "hi", extra: 1 })).toEqual({ type: "message.send", sessionId: id, text: "hi" });
    expect(decodeCommand({ type: "dictation.stop", send: false })).toEqual({ type: "dictation.stop", send: false });
  });
  it("rejects unknown types and bad ids", () => {
    expect(() => decodeCommand({ type: "shell.run", command: "rm -rf /" })).toThrow(DecodeError);
    expect(() => decodeCommand({ type: "run.stop", sessionId: "../../etc" })).toThrow(DecodeError);
  });
});

describe("running chats (#6, #9)", () => {
  const id = "7f3a91c2-4b6e-4d1a-9c3e-2f8b5a6d1e07";
  it("decodes the new chat's id chosen by the front end, and approval answers", () => {
    expect(decodeCommand({ type: "session.create", sessionId: id, text: "hi" })).toEqual({ type: "session.create", sessionId: id, text: "hi" });
    expect(() => decodeCommand({ type: "session.create", text: "hi" })).toThrow(DecodeError);
    expect(decodeCommand({ type: "approval.answer", sessionId: id, approvalId: "approval-1", allow: false }))
      .toEqual({ type: "approval.answer", sessionId: id, approvalId: "approval-1", allow: false });
    expect(() => decodeCommand({ type: "approval.answer", sessionId: id, approvalId: "approval-1", allow: "yes" })).toThrow(DecodeError);
  });
  it("decodes an approval card and a streamed reply", () => {
    const detail = decodeSessionDetail({
      summary: { id, title: "t", state: "active", updatedAt: "2026-12-20T00:00:00Z" },
      messages: [{ kind: "approval", id: "approval-1", title: "Edit a file", detail: "plans/lisbon.md" }],
      run: { kind: "running" },
      resumeCommand: "claude --resume x",
    });
    expect(detail.messages[0]).toEqual({ kind: "approval", id: "approval-1", title: "Edit a file", detail: "plans/lisbon.md" });
    const event = decodeServerEvent({ type: "session.reply", sessionId: id, message: { kind: "assistant", id: "live-1", text: "Hel", streaming: true } });
    expect(event).toEqual({ type: "session.reply", sessionId: id, message: { kind: "assistant", id: "live-1", text: "Hel", streaming: true } });
    expect(() => decodeServerEvent({ type: "session.reply", sessionId: id, message: { kind: "user", id: "u", text: "x" } })).toThrow(DecodeError);
  });
});
