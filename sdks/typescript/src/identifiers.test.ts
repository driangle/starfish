import { describe, it, expect } from "vitest";
import {
  requireIdentifier,
  requireRecipients,
  requireGroupSize,
  requireGroups,
} from "./identifiers.js";

describe("requireIdentifier", () => {
  it("accepts a non-empty string and returns it", () => {
    expect(requireIdentifier("room-1", "Session name")).toBe("room-1");
  });

  it("rejects empty and whitespace-only strings", () => {
    expect(() => requireIdentifier("", "Session name")).toThrow(
      "Session name must be a non-empty string",
    );
    expect(() => requireIdentifier("   ", "Data key")).toThrow(
      "Data key must be a non-empty string",
    );
  });

  it("rejects non-string values", () => {
    expect(() => requireIdentifier(undefined as unknown as string, "Pool name")).toThrow(
      "Pool name must be a non-empty string",
    );
  });
});

describe("requireRecipients", () => {
  it("accepts a single id and a list of ids", () => {
    expect(() => requireRecipients("alice", "send to")).not.toThrow();
    expect(() => requireRecipients(["alice", "bob"], "send to")).not.toThrow();
  });

  it("rejects an empty list", () => {
    expect(() => requireRecipients([], "send to")).toThrow(
      "send to must include at least one recipient",
    );
  });

  it("rejects an empty id in the list", () => {
    expect(() => requireRecipients(["alice", ""], "send to")).toThrow(
      "send to recipient must be a non-empty string",
    );
  });

  it("rejects an empty single id", () => {
    expect(() => requireRecipients("", "send to")).toThrow("must be a non-empty string");
  });
});

describe("requireGroupSize", () => {
  it("accepts integers of at least 2", () => {
    expect(() => requireGroupSize(2, "groupSize")).not.toThrow();
    expect(() => requireGroupSize(8, "groupSize")).not.toThrow();
  });

  it("rejects sizes below 2 and non-integers", () => {
    expect(() => requireGroupSize(1, "groupSize")).toThrow("must be an integer of at least 2");
    expect(() => requireGroupSize(0, "groupSize")).toThrow("must be an integer of at least 2");
    expect(() => requireGroupSize(-3, "groupSize")).toThrow("must be an integer of at least 2");
    expect(() => requireGroupSize(2.5, "groupSize")).toThrow("must be an integer of at least 2");
    expect(() => requireGroupSize(NaN, "groupSize")).toThrow("must be an integer of at least 2");
  });
});

describe("requireGroups", () => {
  it("accepts a non-empty list of non-empty id groups", () => {
    expect(() => requireGroups([["alice", "bob"]], "groups")).not.toThrow();
    expect(() => requireGroups([["a"], ["b", "c"]], "groups")).not.toThrow();
  });

  it("rejects an empty outer array", () => {
    expect(() => requireGroups([], "groups")).toThrow(
      "groups must be a non-empty array of member-id groups",
    );
  });

  it("rejects an empty inner group", () => {
    expect(() => requireGroups([[]], "groups")).toThrow("groups groups must each be non-empty");
  });

  it("rejects an empty member id", () => {
    expect(() => requireGroups([["alice", ""]], "groups")).toThrow(
      "groups member id must be a non-empty string",
    );
  });
});
