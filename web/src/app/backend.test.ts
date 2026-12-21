import { describe, expect, it } from "vitest";
import { readBackend } from "./backend";

describe("readBackend", () => {
  it("accepts mock and server", () => {
    expect(readBackend("mock")).toBe("mock");
    expect(readBackend("server")).toBe("server");
  });
  it("refuses a missing value instead of defaulting", () => {
    expect(() => readBackend(undefined)).toThrow(/got nothing/);
  });
  it("refuses an unknown value", () => {
    expect(() => readBackend("prod")).toThrow(/got "prod"/);
  });
});
