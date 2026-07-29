import { describe, it, expect } from "vitest";
import {
  validatePayloadSize,
  validateTopicName,
  MAX_PRESENCE_SIZE,
  MAX_TOPIC_NAME_LENGTH,
} from "./limits.js";

describe("validatePayloadSize", () => {
  it("accepts payloads within limit", () => {
    expect(() => validatePayloadSize('{"x":1}', MAX_PRESENCE_SIZE, "Test")).not.toThrow();
  });

  it("rejects payloads exceeding limit", () => {
    const large = "x".repeat(MAX_PRESENCE_SIZE + 1);
    expect(() => validatePayloadSize(large, MAX_PRESENCE_SIZE, "Presence payload")).toThrow(
      "exceeds size limit",
    );
  });
});

describe("validateTopicName", () => {
  it("accepts valid topic names", () => {
    expect(() => validateTopicName("lights")).not.toThrow();
    expect(() => validateTopicName("a".repeat(128))).not.toThrow();
  });

  it("rejects topic names exceeding max length (measured in bytes)", () => {
    expect(() => validateTopicName("a".repeat(129))).toThrow("exceeds 128 bytes");
  });

  it("measures byte length, not UTF-16 length, for multibyte topics", () => {
    // 43 emoji × 4 UTF-8 bytes = 172 bytes > 128, but .length is only 86.
    const emoji = "😀".repeat(43);
    expect(emoji.length).toBeLessThanOrEqual(MAX_TOPIC_NAME_LENGTH);
    expect(() => validateTopicName(emoji)).toThrow("exceeds 128 bytes");
  });

  it("rejects empty and whitespace-only topic names", () => {
    expect(() => validateTopicName("")).toThrow("non-empty string");
    expect(() => validateTopicName("   ")).toThrow("non-empty string");
  });
});
