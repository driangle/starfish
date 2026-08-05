# Conformance Vectors

A language-neutral corpus of canonical frames — one per message type in the
Starfish spec. This is step **A2** of the
[76502 decision](../../../docs/internal/decisions/2026-08-02-canonical-schema-vs-conformance-tests.md):
it catches the **structural drift class** (extra/missing fields, casing, envelope
shape) that the live-server behavioral matrix structurally cannot see.

## Vector format

Each `<resource>/<name>.json` file is:

```json
{
  "description": "What this frame is and any drift it guards.",
  "spec": "§ reference(s) in protocol/spec/starfish-v0.1.md",
  "decoded": { "header": { ... }, "payload": { ... } },
  "encoded": { "header": { ... }, "payload": { ... } }
}
```

- **`decoded`** — the canonical in-memory struct an SDK holds.
- **`encoded`** — the exact wire form.

For the JSON-only v0.1 wire the two coincide by construction. Both fields are kept
so the corpus contract is stable and unambiguous about each round-trip direction,
and so a future non-JSON encoding (§28 binary, deferred) can populate a differing
`encoded` without changing the corpus shape.

## How the round-trip test uses these (task 01kz0ge2y)

For each vector, every SDK/server asserts, by **parsed deep-equality** (key order
and whitespace are not significant on the wire):

```
encode(decoded)  ≟  encoded      // no extra fields, none dropped, correct casing
decode(encoded)  ≟  decoded      // every field round-trips into the struct
```

## Guarded drift bugs

| Vector | Guards | How |
| --- | --- | --- |
| `session/join-request-create-unset.json` | **76525** | `create` is absent from the wire; an SDK defaulting `create:true` fails deep-equal. |
| `state/changed-event.json` | **76523** | Pins `op` and `updatedBy`; an SDK dropping them on decode fails. |
| `state/conflict-error-response.json` | **76524** | `details` sits at payload level (sibling of `error`) with the correct code and fields. |
| `client/hello-request.json` | **76501** | Pins the exact wire fields; a leaked local-only `transport` field fails deep-equal. |

## Regenerating

Vectors are emitted from a single hand-authored data module, `_build.mjs`, so the
`decoded`/`encoded` pair stays consistent:

```bash
node _build.mjs      # from protocol/schema/vectors/ ; idempotent, commit the output
```

Every vector's `decoded` and `encoded` are validated against the JSON Schema by
the parent [`../validate.mjs`](../validate.mjs) harness (`npm run validate`).
