/**
 * Per-connection shared-state subscriptions within a session (§12.4), keyed by
 * client id. A client with no entry receives the full `state/changed` firehose; an
 * entry narrows delivery to its exact keys and key prefixes. Owned by a
 * {@link Session}; entries are dropped when the client leaves or disconnects.
 */
export class StateSubscriptions {
  private subs = new Map<string, { keys: Set<string>; prefixes: Set<string> }>();

  /** Union `keys`/`prefixes` into a client's set. Additive; creates on first use. */
  add(clientId: string, keys: string[], prefixes: string[]): void {
    let sub = this.subs.get(clientId);
    if (!sub) {
      sub = { keys: new Set(), prefixes: new Set() };
      this.subs.set(clientId, sub);
    }
    for (const k of keys) sub.keys.add(k);
    for (const p of prefixes) sub.prefixes.add(p);
  }

  /** Remove `keys`/`prefixes` from a client's set. Passing neither clears all of
   * the client's subscriptions. Idempotent. */
  remove(clientId: string, keys: string[], prefixes: string[]): void {
    if (keys.length === 0 && prefixes.length === 0) {
      this.subs.delete(clientId);
      return;
    }
    const sub = this.subs.get(clientId);
    if (!sub) return;
    for (const k of keys) sub.keys.delete(k);
    for (const p of prefixes) sub.prefixes.delete(p);
    if (sub.keys.size === 0 && sub.prefixes.size === 0) {
      this.subs.delete(clientId);
    }
  }

  /** Drop all of a client's subscriptions (on leave/disconnect). */
  clear(clientId: string): void {
    this.subs.delete(clientId);
  }

  /** Whether a session-scoped `key` should reach `clientId`: true when it has no
   * subscription, or the key exactly matches a subscribed key or starts with a
   * subscribed prefix. Prefix matching is a literal string prefix (§12.4). */
  delivers(clientId: string, key: string): boolean {
    const sub = this.subs.get(clientId);
    if (!sub) return true;
    if (sub.keys.has(key)) return true;
    for (const p of sub.prefixes) {
      if (key.startsWith(p)) return true;
    }
    return false;
  }
}
