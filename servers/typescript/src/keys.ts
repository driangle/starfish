/**
 * Composite keys for namespace-scoped registries.
 *
 * A session is identified within its namespace by a `(name, instance)` pair, so
 * the hub's session map is keyed by the `(namespace, name, instance)` triple
 * (protocol spec §3.5, §6.1). Pools are scoped by `(namespace, name)`. The
 * separator is NUL, which cannot appear in a name/namespace/instance string.
 */

export const DEFAULT_NAMESPACE = "default";
export const DEFAULT_INSTANCE = "default";

// NUL separator — disallowed in names/namespaces/instances, so keys are unambiguous.
const SEP = String.fromCharCode(0);

export function sessionKey(
  name: string,
  namespace: string = DEFAULT_NAMESPACE,
  instance: string = DEFAULT_INSTANCE,
): string {
  return `${namespace}${SEP}${name}${SEP}${instance}`;
}

export function poolKey(
  name: string,
  namespace: string = DEFAULT_NAMESPACE,
): string {
  return `${namespace}${SEP}${name}`;
}
