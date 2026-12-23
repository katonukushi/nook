import { describe, expect, it } from "vitest";
import { isSessionId, parseSessionId } from "./contract.ts";
import { DecodeError, decodeMessage, decodeServerEvent, decodeSessionList, decodeWorkspace } from "./decode.ts";

const ID = "7f3a91c2-4b6e-4d1a-9c3e-2f8b5a6d1e07";
const summary = { id: ID, title: "x", state: "ended", endedWithError: false, updatedAt: "2026-12-20T00:00:00Z", folder: null, headless: false, status: null, doing: null };

describe("contract ids", () => {
  it("accepts UUID session ids and rejects others", () => {
    expect(isSessionId(ID)).toBe(true);
    expect(isSessionId("7f3a91c2")).toBe(false);
    expect(() => parseSessionId("nope")).toThrow(TypeError);
  });
});

describe("decoders reject bad data", () => {
  it("rejects retired and unknown session states", () => {
    expect(decodeSessionList([summary])).toEqual([summary]);
    for (const state of ["active", "inactive", "error", "sleeping"]) {
      expect(() => decodeSessionList([{ ...summary, state }])).toThrow(DecodeError);
    }
  });
  it("rejects a nameless workspace and a malformed date", () => {
    expect(() => decodeWorkspace({ path: "b" })).toThrow(DecodeError);
    expect(() => decodeSessionList([{ ...summary, updatedAt: "yesterday" }])).toThrow(DecodeError);
  });
  it("reads the time of a prompt, when there is one", () => {
    const prompt = { kind: "user", id: "a", text: "hi", at: null };
    expect(decodeMessage(prompt)).toEqual(prompt);
    expect(decodeMessage({ ...prompt, at: "2026-12-20T00:00:00Z" })).toMatchObject({ at: "2026-12-20T00:00:00Z" });
    expect(() => decodeMessage({ ...prompt, at: "noon" })).toThrow(DecodeError);
  });
  it("tells a missing field from null", () => {
    expect(decodeMessage({ kind: "activity", id: "a", steps: [{ kind: "read", path: "p", blocked: null }] }))
      .toEqual({ kind: "activity", id: "a", steps: [{ kind: "read", path: "p", blocked: null }] });
    expect(() => decodeMessage({ kind: "activity", id: "a", steps: [{ kind: "read", path: "p" }] })).toThrow(/blocked/);
  });
});

describe("events", () => {
  it("decodes the two events and nothing else", () => {
    expect(decodeServerEvent({ type: "session.changed", id: ID })).toEqual({ type: "session.changed", id: ID });
    expect(decodeServerEvent({ type: "sessions.changed", sessions: [summary] })).toEqual({ type: "sessions.changed", sessions: [summary] });
    expect(() => decodeServerEvent({ type: "session.changed", id: "../../etc" })).toThrow(DecodeError);
    expect(() => decodeServerEvent({ type: "session.reply", id: ID })).toThrow(DecodeError);
  });
});
