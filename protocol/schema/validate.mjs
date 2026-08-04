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

if (failures > 0) {
  console.error(`\n${failures} sample(s) did not match expectation.`);
  process.exit(1);
}
console.log("\nAll samples matched expectation.");
