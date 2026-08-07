import type { PoolMember } from "./pool.js";

/** Two members are compatible when each one's filter is satisfied by the other's
 * attributes. Filters are symmetric: both directions must hold to match. */
export function filtersMatch(a: PoolMember, b: PoolMember): boolean {
  return (
    evaluateFilter(a.filter, a.attributes, b.attributes) &&
    evaluateFilter(b.filter, b.attributes, a.attributes)
  );
}

function evaluateFilter(
  filter: Record<string, unknown> | undefined,
  selfAttrs: Record<string, unknown>,
  targetAttrs: Record<string, unknown>,
): boolean {
  if (!filter) return true;
  for (const [key, value] of Object.entries(filter)) {
    const resolved = value === "@self" ? selfAttrs[key] : value;
    if (!(key in targetAttrs)) return false;
    if (targetAttrs[key] !== resolved) return false;
  }
  return true;
}
