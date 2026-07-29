import { StarfishError } from "./types.js";

export function validateSerializable(value: unknown, label: string): void {
  const seen = new WeakSet();
  walk(value, label, seen);
}

function walk(value: unknown, path: string, seen: WeakSet<object>): void {
  if (value === null || typeof value === "string" || typeof value === "boolean") {
    return;
  }

  if (typeof value === "number") {
    // JSON.stringify silently turns NaN/Infinity into `null`, corrupting data.
    if (!Number.isFinite(value)) {
      throw new StarfishError(
        "VALIDATION_ERROR",
        `${path} is ${value} and cannot be serialized (only finite numbers are allowed)`,
      );
    }
    return;
  }

  if (typeof value === "function") {
    throw new StarfishError("VALIDATION_ERROR", `${path} is a function and cannot be serialized`);
  }

  if (typeof value === "undefined") {
    throw new StarfishError("VALIDATION_ERROR", `${path} is undefined and cannot be serialized`);
  }

  if (typeof value === "symbol") {
    throw new StarfishError("VALIDATION_ERROR", `${path} is a symbol and cannot be serialized`);
  }

  if (typeof value === "bigint") {
    throw new StarfishError("VALIDATION_ERROR", `${path} is a bigint and cannot be serialized`);
  }

  if (typeof value === "object") {
    if (seen.has(value as object)) {
      throw new StarfishError("VALIDATION_ERROR", `${path} contains a circular reference`);
    }

    if (Array.isArray(value)) {
      seen.add(value as object);
      for (let i = 0; i < value.length; i++) {
        walk(value[i], `${path}[${i}]`, seen);
      }
      seen.delete(value as object);
      return;
    }

    // Only plain objects survive a JSON round-trip intact. Map/Set serialize to
    // `{}` (total data loss), Date becomes an ISO string that never parses back
    // to a Date, and TypedArrays become sparse index maps — reject them all so
    // the corruption surfaces as an error instead of silent bad data.
    if (!isPlainObject(value)) {
      throw new StarfishError(
        "VALIDATION_ERROR",
        `${path} is a ${describeType(value)} and cannot be serialized; convert it to a plain object or array first`,
      );
    }

    seen.add(value as object);
    for (const key of Object.keys(value as Record<string, unknown>)) {
      walk((value as Record<string, unknown>)[key], `${path}.${key}`, seen);
    }
    seen.delete(value as object);
  }
}

/** True only for `{}`-style objects (prototype is `Object.prototype` or null). */
function isPlainObject(value: object): boolean {
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/** A human-readable type name for error messages (e.g. "Map", "Date"). */
function describeType(value: object): string {
  const ctor = (value as { constructor?: { name?: string } }).constructor;
  return ctor?.name ?? "non-plain object";
}
