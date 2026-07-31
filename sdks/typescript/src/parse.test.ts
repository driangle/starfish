import { describe, it, expect } from "vitest";
import type { StarfishFrame } from "./types.js";
import {
  requirePayload,
  requireString,
  requireNumber,
  optionalString,
  optionalNumber,
} from "./parse.js";

function frame(payload?: Record<string, unknown>): StarfishFrame {
  return { header: { id: "r1", resource: "data", method: "get", kind: "response" }, payload };
}

describe("requirePayload", () => {
  it("returns the payload when present", () => {
    expect(requirePayload(frame({ a: 1 }), "ctx")).toEqual({ a: 1 });
  });

  it("throws MALFORMED_RESPONSE when payload is absent", () => {
    expect(() => requirePayload(frame(undefined), "Data get")).toThrow(
      "Data get: server response had no payload",
    );
    try {
      requirePayload(frame(undefined), "Data get");
    } catch (err) {
      expect((err as { code?: string }).code).toBe("MALFORMED_RESPONSE");
    }
  });
});

describe("requireString / requireNumber", () => {
  it("returns well-typed values", () => {
    const p = { key: "score", version: 3 };
    expect(requireString(p, "key", "ctx")).toBe("score");
    expect(requireNumber(p, "version", "ctx")).toBe(3);
  });

  it("throws when a string field is missing or wrong-typed", () => {
    expect(() => requireString({ key: 42 }, "key", "ctx")).toThrow(
      'ctx: expected "key" to be a string, got number',
    );
    expect(() => requireString({}, "key", "ctx")).toThrow("got undefined");
    expect(() => requireString({ key: null }, "key", "ctx")).toThrow("got null");
  });

  it("throws when a number field is missing, non-finite, or wrong-typed", () => {
    expect(() => requireNumber({ version: "1" }, "version", "ctx")).toThrow(
      'ctx: expected "version" to be a number, got string',
    );
    expect(() => requireNumber({ version: NaN }, "version", "ctx")).toThrow("to be a number");
    expect(() => requireNumber({}, "version", "ctx")).toThrow("got undefined");
  });
});

describe("optionalString / optionalNumber", () => {
  it("returns undefined when absent or null", () => {
    expect(optionalString({}, "project", "ctx")).toBeUndefined();
    expect(optionalString({ project: null }, "project", "ctx")).toBeUndefined();
    expect(optionalNumber({}, "serverTime", "ctx")).toBeUndefined();
  });

  it("returns the value when present and well-typed", () => {
    expect(optionalString({ project: "studio-42" }, "project", "ctx")).toBe("studio-42");
    expect(optionalNumber({ serverTime: 10 }, "serverTime", "ctx")).toBe(10);
  });

  it("throws when present but wrong-typed", () => {
    expect(() => optionalString({ project: 5 }, "project", "ctx")).toThrow("to be a string");
    expect(() => optionalNumber({ serverTime: "x" }, "serverTime", "ctx")).toThrow(
      "to be a number",
    );
  });
});
