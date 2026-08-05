import { StarfishError, type StarfishFrame } from "./types.js";

/**
 * Typed extractors for untrusted server response payloads. The server contract
 * is not enforced by the type system, so casting `response.payload!.x as T`
 * yields silently-wrong `StateResult`s (or a raw `TypeError` from the `!`) when a
 * frame is malformed. These helpers validate the shape and surface a typed
 * `MALFORMED_RESPONSE` `StarfishError` instead.
 */

/** Returns the response payload, or throws if the server sent none. */
export function requirePayload(response: StarfishFrame, context: string): Record<string, unknown> {
  const payload = response.payload;
  if (!payload || typeof payload !== "object") {
    throw new StarfishError("MALFORMED_RESPONSE", `${context}: server response had no payload`);
  }
  return payload;
}

export function requireString(
  payload: Record<string, unknown>,
  key: string,
  context: string,
): string {
  const value = payload[key];
  if (typeof value !== "string") {
    throw new StarfishError(
      "MALFORMED_RESPONSE",
      `${context}: expected "${key}" to be a string, got ${describe(value)}`,
    );
  }
  return value;
}

export function requireNumber(
  payload: Record<string, unknown>,
  key: string,
  context: string,
): number {
  const value = payload[key];
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new StarfishError(
      "MALFORMED_RESPONSE",
      `${context}: expected "${key}" to be a number, got ${describe(value)}`,
    );
  }
  return value;
}

/** Reads an optional string field: `undefined` if absent, throws if present but wrong-typed. */
export function optionalString(
  payload: Record<string, unknown>,
  key: string,
  context: string,
): string | undefined {
  const value = payload[key];
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string") {
    throw new StarfishError(
      "MALFORMED_RESPONSE",
      `${context}: expected "${key}" to be a string, got ${describe(value)}`,
    );
  }
  return value;
}

/** Reads an optional number field: `undefined` if absent, throws if present but wrong-typed. */
export function optionalNumber(
  payload: Record<string, unknown>,
  key: string,
  context: string,
): number | undefined {
  const value = payload[key];
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new StarfishError(
      "MALFORMED_RESPONSE",
      `${context}: expected "${key}" to be a number, got ${describe(value)}`,
    );
  }
  return value;
}

function describe(value: unknown): string {
  if (value === null) return "null";
  if (Array.isArray(value)) return "an array";
  return typeof value;
}
