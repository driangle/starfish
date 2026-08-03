import type { Session } from "./session.js";

/** Build the opt-in join-time data snapshot (§6.5). Returns `undefined` for the
 * default `"none"` (or an omitted request); `"manifest"` yields `{ key, version }`
 * per session-scoped key, `"values"` adds the inline `data`. self-scoped values
 * are never included. */
export function buildJoinSnapshot(
  session: Session,
  mode: "none" | "manifest" | "values" | undefined,
): { data: unknown[] } | undefined {
  if (mode !== "manifest" && mode !== "values") return undefined;
  const entries = session.data.sessionEntries();
  const data = entries.map((entry) =>
    mode === "values"
      ? { key: entry.key, version: entry.version, data: entry.data }
      : { key: entry.key, version: entry.version },
  );
  return { data };
}
