import type { StarfishFrame } from "./types.js";
import { nextId } from "./id.js";

/**
 * The per-connection shared-state subscription set (§12.4): the keys and prefixes
 * this connection has registered plus the delivery predicate that filters
 * `state/changed` events against them. Empty means "firehose" — every
 * `session`-scoped change is delivered.
 */
export class StateSubscriptions {
  private keys = new Set<string>();
  private prefixes = new Set<string>();

  add(keys: string[], prefixes: string[]): void {
    for (const k of keys) this.keys.add(k);
    for (const p of prefixes) this.prefixes.add(p);
  }

  remove(keys: string[], prefixes: string[]): void {
    for (const k of keys) this.keys.delete(k);
    for (const p of prefixes) this.prefixes.delete(p);
  }

  clear(): void {
    this.keys.clear();
    this.prefixes.clear();
  }

  isEmpty(): boolean {
    return this.keys.size === 0 && this.prefixes.size === 0;
  }

  snapshot(): { keys: string[]; prefixes: string[] } {
    return { keys: Array.from(this.keys), prefixes: Array.from(this.prefixes) };
  }

  /**
   * Whether a `state/changed` event should reach handlers (§12.4): `self`-scoped
   * changes always deliver; with no subscription every change delivers (the
   * firehose); otherwise the key must match a subscribed key exactly or start
   * with a subscribed prefix.
   */
  delivers(key: string, scope: "self" | "session"): boolean {
    if (scope === "self") return true;
    if (this.isEmpty()) return true;
    if (this.keys.has(key)) return true;
    for (const p of this.prefixes) {
      if (key.startsWith(p)) return true;
    }
    return false;
  }
}

/**
 * Builds a `state/subscribe` or `state/unsubscribe` request. Keys and prefixes are
 * included only when non-empty; scope is always `"session"` (§12.4).
 */
export function subscriptionFrame(
  method: "subscribe" | "unsubscribe",
  session: string,
  keys: string[],
  prefixes: string[],
): StarfishFrame {
  const payload: Record<string, unknown> = { scope: "session" };
  if (keys.length > 0) payload.keys = keys;
  if (prefixes.length > 0) payload.prefixes = prefixes;
  return {
    header: { id: nextId("ssub"), resource: "state", method, kind: "request", session },
    payload,
  };
}
