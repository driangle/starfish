import type { Session } from "./session.js";

/** Build the opt-in join-time state snapshot (§6.5). Returns `undefined` for the
 * default `"none"` (or an omitted request); `"manifest"` yields `{ key, version }`
 * per session-scoped key, `"values"` adds the inline `value`. self-scoped values
 * are never included. */
export function buildJoinSnapshot(
  session: Session,
  mode: "none" | "manifest" | "values" | undefined,
): { state: unknown[] } | undefined {
  if (mode !== "manifest" && mode !== "values") return undefined;
  const entries = session.state.sessionEntries();
  const state = entries.map((entry) =>
    mode === "values"
      ? { key: entry.key, version: entry.version, value: entry.value }
      : { key: entry.key, version: entry.version },
  );
  return { state };
}
