import type { StarfishFrame } from "./types.js";

/**
 * Parses a raw WebSocket message into a {@link StarfishFrame}, returning `null`
 * for anything that isn't a well-formed frame. A malformed/non-JSON payload
 * must never throw out of the `onmessage` callback, and a frame missing its
 * `header` is dropped before it reaches the dispatch path.
 */
export function parseInboundFrame(ev: any): StarfishFrame | null {
  const data = typeof ev.data === "string" ? ev.data : String(ev.data);

  let frame: unknown;
  try {
    frame = JSON.parse(data);
  } catch {
    return null;
  }

  if (
    !frame ||
    typeof frame !== "object" ||
    !("header" in frame) ||
    typeof (frame as StarfishFrame).header !== "object" ||
    (frame as StarfishFrame).header === null
  ) {
    return null;
  }

  return frame as StarfishFrame;
}
