import { StarfishError } from "./types.js";

export const MAX_WS_MESSAGE_SIZE = 64 * 1024;
export const MAX_RTC_CONTROL_SIZE = 64 * 1024;
export const MAX_RTC_STREAM_SIZE = 16 * 1024;
export const MAX_PRESENCE_SIZE = 8 * 1024;
export const MAX_STATE_VALUE_SIZE = 256 * 1024;
export const MAX_TOPIC_NAME_LENGTH = 128;
export const MAX_CLIENT_META_SIZE = 16 * 1024;

export function validatePayloadSize(json: string, limit: number, label: string): void {
  const size = new TextEncoder().encode(json).byteLength;
  if (size > limit) {
    throw new StarfishError(
      "PAYLOAD_TOO_LARGE",
      `${label} exceeds size limit: ${size} bytes > ${limit} bytes`,
    );
  }
}

export function validateTopicName(topic: string): void {
  if (typeof topic !== "string" || topic.trim().length === 0) {
    throw new StarfishError("VALIDATION_ERROR", "Topic name must be a non-empty string");
  }
  // Measure UTF-8 bytes, matching every other limit and the byte-based server
  // limit — a multibyte topic valid client-side must not be rejected server-side.
  const size = new TextEncoder().encode(topic).byteLength;
  if (size > MAX_TOPIC_NAME_LENGTH) {
    throw new StarfishError(
      "TOPIC_NAME_TOO_LONG",
      `Topic name exceeds ${MAX_TOPIC_NAME_LENGTH} bytes: "${topic}"`,
    );
  }
}

/**
 * Enforces {@link MAX_CLIENT_META_SIZE} on a client/join metadata bag at the
 * boundary. A no-op when meta is omitted. The whole-frame WS limit (64 KB) is
 * far larger, so meta needs its own dedicated check.
 */
export function validateMetaSize(meta: Record<string, unknown> | undefined, label: string): void {
  if (meta === undefined) return;
  const json = JSON.stringify(meta);
  validatePayloadSize(json, MAX_CLIENT_META_SIZE, label);
}
