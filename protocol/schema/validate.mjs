// Validation harness for the Starfish wire-protocol JSON Schema.
//
// Loads every *.schema.json in this directory, then checks the sample frames:
//   samples/valid/*.json   must validate against envelope.schema.json
//   samples/invalid/*.json must be rejected by envelope.schema.json
//
// Exits non-zero if any sample validates against expectation. Run with:
//   npm install && npm run validate   (from protocol/schema/)

import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import Ajv2020 from "ajv/dist/2020.js";

const here = dirname(fileURLToPath(import.meta.url));

const readJson = (path) => JSON.parse(readFileSync(path, "utf8"));

const schemaFiles = readdirSync(here).filter((f) => f.endsWith(".schema.json"));
const ajv = new Ajv2020({ allErrors: true, strict: false });
for (const file of schemaFiles) {
  ajv.addSchema(readJson(join(here, file)));
}

const validateFrame = ajv.getSchema(
  "https://starfish.dev/schema/envelope.schema.json",
);

const listSamples = (subdir) => {
  const dir = join(here, "samples", subdir);
  return readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .map((f) => ({ name: `${subdir}/${f}`, frame: readJson(join(dir, f)) }));
};

let failures = 0;
const report = (ok, name, detail) => {
  if (ok) {
    console.log(`  ok    ${name}`);
  } else {
    failures += 1;
    console.log(`  FAIL  ${name}${detail ? ` — ${detail}` : ""}`);
  }
};

console.log("valid frames (must pass):");
for (const { name, frame } of listSamples("valid")) {
  const ok = validateFrame(frame);
  report(
    ok,
    name,
    ok ? "" : ajv.errorsText(validateFrame.errors, { separator: "; " }),
  );
}

console.log("invalid frames (must be rejected):");
for (const { name, frame } of listSamples("invalid")) {
  const rejected = !validateFrame(frame);
  report(rejected, name, rejected ? "" : "unexpectedly validated");
}

// Conformance vectors: every vector's decoded struct AND encoded wire form must
// validate against the envelope schema (task 01kz0gdyd acceptance criterion).
const listVectors = () => {
  const root = join(here, "vectors");
  const out = [];
  const walk = (dir, prefix) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        walk(join(dir, entry.name), `${prefix}${entry.name}/`);
      } else if (entry.name.endsWith(".json")) {
        out.push({ name: `${prefix}${entry.name}`, vector: readJson(join(dir, entry.name)) });
      }
    }
  };
  walk(root, "");
  return out.sort((a, b) => a.name.localeCompare(b.name));
};

console.log("conformance vectors (decoded + encoded must validate):");
for (const { name, vector } of listVectors()) {
  for (const form of ["decoded", "encoded"]) {
    if (!(form in vector)) {
      report(false, `${name} [${form}]`, "missing form");
      continue;
    }
    const ok = validateFrame(vector[form]);
    report(
      ok,
      `${name} [${form}]`,
      ok ? "" : ajv.errorsText(validateFrame.errors, { separator: "; " }),
    );
  }
}

if (failures > 0) {
  console.error(`\n${failures} sample(s) did not match expectation.`);
  process.exit(1);
}
console.log("\nAll samples matched expectation.");
