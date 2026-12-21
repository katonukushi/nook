import { describe, expect, it } from "vitest";
import { describeTool } from "./runner.ts";

const ask = (tool: string, input: Record<string, unknown>): { readonly title: string; readonly detail: string } =>
  describeTool({ requestId: "r", tool, input }, "/work/trip");

describe("approval cards say what Claude wants to do", () => {
  it("shows commands as they are", () => {
    expect(ask("Bash", { command: "rm -rf build" })).toEqual({ title: "Run a command", detail: "rm -rf build" });
  });
  it("shows paths inside the workspace relative to it, others in full", () => {
    expect(ask("Edit", { file_path: "/work/trip/plans/lisbon.md" })).toEqual({ title: "Edit a file", detail: "plans/lisbon.md" });
    expect(ask("Write", { file_path: "/etc/hosts" })).toEqual({ title: "Write a file", detail: "/etc/hosts" });
    expect(ask("Write", { file_path: "/work/trip-old/a.md" })).toEqual({ title: "Write a file", detail: "/work/trip-old/a.md" });
  });
  it("falls back to the tool name and its input", () => {
    expect(ask("mcp__notes__add", { text: "hi" })).toEqual({ title: "Use mcp__notes__add", detail: '{"text":"hi"}' });
  });
});
