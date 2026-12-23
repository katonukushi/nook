import { describe, expect, it } from "vitest";
import { decodeSessionDetail, decodeSessionList, decodeWorkspace, decodeWorkspaceContext } from "@nook/contract";
import { SCENARIOS, createMockApi } from "./mock";

const roundTrip = (value: object): unknown => {
  const parsed: unknown = JSON.parse(JSON.stringify(value));
  return parsed;
};

describe("decoders accept everything the mock back end produces", () => {
  it.each(SCENARIOS.map((s) => s.id))("scenario %s", async (scenario) => {
    const api = createMockApi(scenario, 0);
    const [workspace, sessions, context] = await Promise.all([api.getWorkspace(), api.listSessions(), api.getContext()]);
    expect(decodeWorkspace(roundTrip(workspace))).toEqual(workspace);
    expect(decodeSessionList(roundTrip(sessions))).toEqual(sessions);
    expect(decodeWorkspaceContext(roundTrip(context))).toEqual(context);
    for (const s of sessions) {
      const detail = await api.getSession(s.id);
      expect(decodeSessionDetail(roundTrip(detail))).toEqual(detail);
    }
  });
});
