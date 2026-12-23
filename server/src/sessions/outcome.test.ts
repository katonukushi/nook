import { describe, expect, it } from "vitest";
import type { Json } from "../json.ts";
import { commandHead, frictionOf, type ToolCall } from "./outcome.ts";

const bash = (command: string): ToolCall => ({ name: "Bash", input: { command } });
const result = (content = "", isError = true): Json => ({ type: "tool_result", content, is_error: isError });
const of = (line: Json, call: ToolCall, output = ""): readonly (readonly [string, string, string | null])[] =>
  frictionOf(line, result(output), call).map((f) => [f.cause, f.subject, f.fix]);

describe("commandHead", () => {
  it.each([
    ["git push -u origin main", "git push"],
    ["cd ~/x && FOO=1 git status", "git status"],
    ["ls -la", "ls"],
    ["/nix/store/abc-python3/bin/python3 -c 'x'", "python3"],
    ["npx -y gh-axi issue list", "npx -y gh-axi"],
    ["", ""],
  ])("%s is %s", (command, head) => { expect(commandHead(command)).toBe(head); });
});

describe("frictionOf (docs/session-format.md, tool results)", () => {
  it("finds nothing in a call that just ran", () => {
    expect(of({ permissionDecision: { decision: "accept", source: "config" } }, bash("ls"), "a\nb")).toEqual([]);
    expect(of({}, bash("ls"), "a")).toEqual([]);
  });
  it("counts approvals you gave by hand and suggests a rule for one subcommand", () => {
    const line = { permissionDecision: { decision: "accept", source: "user_temporary", reasonType: "mode" } };
    expect(of(line, bash("git push origin"))).toEqual([["asked", "git push", '{"permissions":{"allow":["Bash(git push *)"]}}']]);
    expect(of(line, { name: "mcp__figma__get", input: {} })).toEqual([["asked", "mcp__figma__get", '{"permissions":{"allow":["mcp__figma__get"]}}']]);
  });
  it("never suggests a rule for a program that can run anything, or past a safety check", () => {
    const line = { permissionDecision: { decision: "accept", source: "user_temporary" } };
    for (const command of ["rm -rf x", "sudo ls", "curl https://x", "bash -c x", "python3 x.py"]) expect(of(line, bash(command))[0]?.[2]).toBeNull();
    const risky = { permissionDecision: { decision: "accept", source: "user_temporary", circuitBreaker: "x" } };
    expect(of(risky, bash("git push"))[0]?.[2]).toBeNull();
  });
  it("does not count questions Claude asked you", () => {
    expect(of({ permissionDecision: { decision: "accept", source: "user_temporary" } }, { name: "AskUserQuestion", input: {} })).toEqual([]);
  });
  it.each([
    [{ source: "user_reject" }, "you"],
    [{ source: "hook" }, "hook"],
    [{ source: "config", reasonType: "classifier" }, "classifier"],
    [{ source: "config", reasonType: "rule" }, "rule"],
  ])("names who stopped a call: %o", (decision, cause) => {
    expect(of({ permissionDecision: { decision: "reject", ...decision } }, bash("git push"))[0]?.[0]).toBe(cause);
  });
  it("lists every host the sandbox blocked once", () => {
    const line = { sandboxed: true, sandboxViolations: [{ kind: "network", host: "a.org", port: 443 }, { kind: "network", host: "a.org", port: 80 }, { kind: "network", host: "b.org", port: 443 }] };
    expect(of(line, bash("curl https://a.org"))).toEqual([
      ["sandbox", "a.org", '{"sandbox":{"network":{"allowedDomains":["a.org"]}}}'],
      ["sandbox", "b.org", '{"sandbox":{"network":{"allowedDomains":["b.org"]}}}'],
    ]);
  });
  it("recognises a write the sandbox denied, only inside the sandbox, and protects .git", () => {
    const output = "touch: /opt/data/x.txt: Operation not permitted";
    expect(of({ sandboxed: true, cwd: "/w" }, bash("touch /opt/data/x.txt"), output)).toEqual([
      ["sandbox", "/opt/data/x.txt", '{"sandbox":{"filesystem":{"allowWrite":["/opt/data"]}}}'],
    ]);
    expect(of({}, bash("touch /opt/data/x.txt"), output)).toEqual([]);
    expect(of({ sandboxed: true, cwd: "/w" }, bash("x"), "x: .git/config: Operation not permitted")).toEqual([["sandbox", "/w/.git/config", null]]);
  });
  it.each(["(eval):1: command not found: jq", "zsh:3: command not found: jq", "bash: line 1: jq: command not found", "/bin/sh: jq: command not found"])("finds missing commands: %s", (output) => {
    expect(of({}, bash("jq ."), output)).toEqual([["missing", "jq", null]]);
  });
});
