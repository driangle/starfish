import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseInboundFrame } from "./inbound-frame.js";

// Conformance round-trip against the shared language-neutral vector corpus at
// protocol/schema/vectors/. For every vector, the real inbound parse path must
// accept the canonical frame, and re-encoding it must reproduce the vector's
// `encoded` wire form (deep-equal, so key order is not significant).
//
// The TypeScript SDK uses the wire field names directly and models frames as
// plain objects — there is no runtime header-mapping layer to drift — so this
// doubles as a check that every canonical frame is accepted by the real inbound
// path and that each vector's decoded/encoded forms coincide. The load-bearing
// header-mapping coverage lives in the SDKs that rename fields (Swift, Python)
// or custom-serialize the `to` union (Go, JVM).

const vectorsDir = join(
  dirname(fileURLToPath(import.meta.url)),
  "../../../protocol/schema/vectors",
);

type Vector = { decoded: unknown; encoded: unknown };

function loadVectors(): Array<{ name: string; vector: Vector }> {
  const out: Array<{ name: string; vector: Vector }> = [];
  const walk = (dir: string, prefix: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        walk(join(dir, entry.name), `${prefix}${entry.name}/`);
      } else if (entry.name.endsWith(".json")) {
        const vector = JSON.parse(readFileSync(join(dir, entry.name), "utf8")) as Vector;
        out.push({ name: `${prefix}${entry.name}`, vector });
      }
    }
  };
  walk(vectorsDir, "");
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

describe("wire conformance vectors", () => {
  const vectors = loadVectors();
  expect(vectors.length).toBeGreaterThan(0);

  for (const { name, vector } of vectors) {
    it(`${name} round-trips`, () => {
      for (const form of ["decoded", "encoded"] as const) {
        const frame = parseInboundFrame({ data: JSON.stringify(vector[form]) });
        expect(frame, `${form} was rejected by parseInboundFrame`).not.toBeNull();
        const reencoded = JSON.parse(JSON.stringify(frame));
        expect(reencoded).toEqual(vector.encoded);
      }
    });
  }
});
