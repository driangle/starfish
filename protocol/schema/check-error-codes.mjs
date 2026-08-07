// Cross-SDK error-code completeness guard.
//
// The normative set of ServerErrorCode values lives in error.schema.json
// ($defs.ServerErrorCode). This check asserts that every SDK which maintains an
// EXHAUSTIVE enumeration of server error codes enumerates exactly that set —
// no missing codes (a caller switching on the enum would silently mishandle
// one) and no stray codes (a typo or stale code).
//
// Scope per SDK:
//   TS / Python / Swift  — exhaustive enumerations; must equal the canonical set.
//   Go                   — a small set of convenience constants (code is a plain
//                          string type); checked as a SUBSET (no stray codes),
//                          not required to be complete.
//   JVM                  — models the server code as an open String (no enum);
//                          exempt, like the schema's own open `code` field.
//
// Run:  node check-error-codes.mjs   (from protocol/schema/)

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(here, "..", "..");

const canonical = new Set(
  JSON.parse(readFileSync(join(here, "error.schema.json"), "utf8")).$defs
    .ServerErrorCode.enum,
);

// Extract code-shaped string literals ("a.b" or "internal_error") from a slice
// of a source file, so we don't pick up unrelated dotted strings elsewhere.
const CODE_RE = /"([a-z][a-z_]*(?:\.[a-z_]+)+|internal_error)"/g;

const sliceBetween = (text, startMarker, endMarker) => {
  const start = text.indexOf(startMarker);
  if (start === -1) throw new Error(`marker not found: ${startMarker}`);
  const end = text.indexOf(endMarker, start + startMarker.length);
  if (end === -1) throw new Error(`end marker not found: ${endMarker}`);
  return text.slice(start, end);
};

const codesIn = (text) =>
  new Set([...text.matchAll(CODE_RE)].map((m) => m[1]));

const read = (rel) => readFileSync(join(repoRoot, rel), "utf8");

const sdks = [
  {
    name: "TypeScript",
    mode: "exhaustive",
    codes: () => {
      const block = sliceBetween(
        read("sdks/typescript/src/error-types.ts"),
        "export type ServerErrorCode =",
        ";",
      );
      return codesIn(block);
    },
  },
  {
    name: "Python",
    mode: "exhaustive",
    codes: () => {
      const block = sliceBetween(
        read("sdks/python/starfish/types.py"),
        "ServerErrorCode = Literal[",
        "]",
      );
      return codesIn(block);
    },
  },
  {
    name: "Swift",
    mode: "exhaustive",
    codes: () => {
      // Server codes are the enum cases whose raw value is a lowercase/dotted
      // string; the client-side ErrorCode enum uses UPPER_SNAKE values.
      const text = read("sdks/swift/Sources/StarfishClient/StarfishError.swift");
      const cases = [...text.matchAll(/case\s+\w+\s*=\s*("[^"]+")/g)].map(
        (m) => m[1],
      );
      return codesIn(cases.join(" "));
    },
  },
  {
    name: "Go",
    mode: "subset",
    codes: () => {
      const text = read("sdks/golang/starfish/errors.go");
      const values = [...text.matchAll(/ErrorCode\s*=\s*("[^"]+")/g)].map(
        (m) => m[1],
      );
      return codesIn(values.join(" "));
    },
  },
];

let failures = 0;
const diff = (a, b) => [...a].filter((x) => !b.has(x)).sort();

console.log(`Canonical ServerErrorCode set: ${canonical.size} codes\n`);
for (const sdk of sdks) {
  const codes = sdk.codes();
  const missing = diff(canonical, codes);
  const extra = diff(codes, canonical);

  if (sdk.mode === "exhaustive") {
    const ok = missing.length === 0 && extra.length === 0;
    console.log(`  ${ok ? "ok  " : "FAIL"} ${sdk.name} (exhaustive): ${codes.size} codes`);
    if (missing.length) console.log(`         missing: ${missing.join(", ")}`);
    if (extra.length) console.log(`         stray:   ${extra.join(", ")}`);
    if (!ok) failures += 1;
  } else {
    // subset: only stray (non-canonical) codes are a failure
    const ok = extra.length === 0;
    console.log(`  ${ok ? "ok  " : "FAIL"} ${sdk.name} (subset): ${codes.size} convenience codes`);
    if (extra.length) console.log(`         stray:   ${extra.join(", ")}`);
    if (!ok) failures += 1;
  }
}
console.log("\n  --  JVM: server code modeled as an open String — exempt.");

if (failures > 0) {
  console.error(`\n${failures} SDK(s) diverge from the canonical error-code set.`);
  process.exit(1);
}
console.log("\nAll enumerated SDKs match the canonical error-code set.");
