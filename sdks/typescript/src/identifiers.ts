import { StarfishError } from "./types.js";

/**
 * Client-boundary validation for required identifiers and small structured
 * inputs. Empty or whitespace-only ids (session/data-key/recipient/pool names)
 * are meaningless to the server and are far better caught here with an
 * actionable error than silently sent and rejected mid-protocol.
 */

/** Rejects an empty or whitespace-only required identifier. */
export function requireIdentifier(value: string, label: string): string {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new StarfishError("VALIDATION_ERROR", `${label} must be a non-empty string`);
  }
  return value;
}

/** Validates a message recipient (`to`): a non-empty id, or a non-empty list of them. */
export function requireRecipients(to: string | string[], label: string): void {
  const list = Array.isArray(to) ? to : [to];
  if (list.length === 0) {
    throw new StarfishError("VALIDATION_ERROR", `${label} must include at least one recipient`);
  }
  for (const id of list) {
    requireIdentifier(id, `${label} recipient`);
  }
}

/** Validates a pool `groupSize`: an integer of at least 2 (a group needs a pair). */
export function requireGroupSize(groupSize: number, label: string): void {
  if (!Number.isInteger(groupSize) || groupSize < 2) {
    throw new StarfishError(
      "VALIDATION_ERROR",
      `${label} must be an integer of at least 2, got ${String(groupSize)}`,
    );
  }
}

/** Validates `pool.assign` groups: a non-empty list of non-empty member-id groups. */
export function requireGroups(groups: string[][], label: string): void {
  if (!Array.isArray(groups) || groups.length === 0) {
    throw new StarfishError(
      "VALIDATION_ERROR",
      `${label} must be a non-empty array of member-id groups`,
    );
  }
  for (const group of groups) {
    if (!Array.isArray(group) || group.length === 0) {
      throw new StarfishError("VALIDATION_ERROR", `${label} groups must each be non-empty`);
    }
    for (const id of group) {
      requireIdentifier(id, `${label} member id`);
    }
  }
}
