import { describe, expect, it } from "vitest";
import { isSessionId, parseSessionId } from "./contract";
import { DecodeError, decodeCommandResult, decodeServerEvent, decodeSessionDetail, decodeSessionList, decodeWorkspace } from "./decode";
import { SCENARIOS, createMockApi } from "./mock";

const roundTrip = (value: object): unknown => {
  const parsed: unknown = JSON.parse(JSON.stringify(value));
  return parsed;
};

describe("contract ids", () => {
  it("accepts UUID session ids and rejects others", () => {
    expect(isSessionId("7f3a91c2-4b6e-4d1a-9c3e-2f8b5a6d1e07")).toBe(true);
    expect(isSessionId("7f3a91c2")).toBe(false);
    expect(() => parseSessionId("nope")).toThrow(TypeError);
  });
});

describe("decoders accept everything the mock back end produces", () => {
  for (const scenario of SCENARIOS) {
    it(`scenario ${scenario.id}`, async () => {
      const api = createMockApi(scenario.id, 0);
      expect(decodeWorkspace(roundTrip(await api.getWorkspace()))).toEqual(await api.getWorkspace());
      const sessions = await api.listSessions();
      expect(decodeSessionList(roundTrip(sessions))).toEqual(sessions);
      for (const s of sessions) {
        const detail = await api.getSession(s.id);
        expect(decodeSessionDetail(roundTrip(detail))).toEqual(detail);
        expect(decodeServerEvent(roundTrip({ type: "session.changed", session: detail }))).toEqual({ type: "session.changed", session: detail });
      }
    });
  }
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
