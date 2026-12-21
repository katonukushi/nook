import { describe, expect, it } from "vitest";
import { decodeServerEvent, decodeSessionDetail, decodeSessionList, decodeWorkspace } from "@nook/contract";
import { SCENARIOS, createMockApi } from "./mock";

const roundTrip = (value: object): unknown => {
  const parsed: unknown = JSON.parse(JSON.stringify(value));
  return parsed;
};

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
