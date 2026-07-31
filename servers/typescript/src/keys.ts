/**
 * Composite keys for project-scoped registries.
 *
 * A session is identified within its Project by a `(name, instance)` pair, so
 * the hub's session map is keyed by the `(project, name, instance)` triple
 * (protocol spec §3.5, §6.1). Pools are scoped by `(project, name)`. The
 * separator is NUL, which cannot appear in a name/project/instance string.
 */

export const DEFAULT_PROJECT = "default";
export const DEFAULT_INSTANCE = "default";

// NUL separator — disallowed in names/projects/instances, so keys are unambiguous.
const SEP = String.fromCharCode(0);

export function sessionKey(
  name: string,
  project: string = DEFAULT_PROJECT,
  instance: string = DEFAULT_INSTANCE,
): string {
  return `${project}${SEP}${name}${SEP}${instance}`;
}

export function poolKey(
  name: string,
  project: string = DEFAULT_PROJECT,
): string {
  return `${project}${SEP}${name}`;
}
