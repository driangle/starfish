# Wire Protocol Schema

Machine-readable [JSON Schema](https://json-schema.org/) (draft 2020-12) for the
Starfish wire protocol. This is the **normative source** the prose spec
([`../spec/starfish-v0.1.md`](../spec/starfish-v0.1.md)) references for the frame
envelope, delivery options, resource/method vocabulary, and error codes.

## Files

| File                       | Covers                                                                 |
| -------------------------- | ---------------------------------------------------------------------- |
| `envelope.schema.json`     | The `{ header, payload }` frame (spec §4). Root schema; `$ref`s the others. |
| `delivery.schema.json`     | `header.delivery` options (spec §5).                                   |
| `error.schema.json`        | The error object shape and the `ServerErrorCode` enum (spec §20).      |
| `vocabulary.schema.json`   | The `resource`/`method` vocabulary (spec §4.3).                        |

`envelope.schema.json` is the entry point — validate whole frames against
`https://starfish.dev/schema/envelope.schema.json`.

[`vectors/`](vectors/) holds the language-neutral conformance-vector corpus — one
canonical `{ decoded, encoded }` frame per message type, the golden reference the
per-SDK round-trip tests check against. See [`vectors/README.md`](vectors/README.md).

## Design notes

- **Version is pinned.** `header.v`, when present, MUST be `1`. It is required in
  the hello/welcome handshake and optional afterwards (spec §4.4).
- **The schema does not falsely reject valid frames.** `payload` is left open
  (any object, or `null` for the retained-clear case), `header.meta` is an open
  bag, optional header fields accept explicit `null` (null-omission), and the
  JVM SDK's scalar-payload wrapping (`{ "data": value }`) is a plain object and
  validates as-is.
- **`resource`, `method`, and error `code` are open strings.** Their known values
  are documented as non-enforcing `$defs` (`vocabulary.schema.json` /
  `error.schema.json`) so extension and forward-compatible frames still validate.
  The one closed set the envelope enforces on the wire is `error` object shape
  for `status: "error"` responses.

## Validating sample frames

`samples/valid/` holds real frames (one per representative message type) that
MUST validate; `samples/invalid/` holds frames that MUST be rejected. The harness
checks both, plus the `decoded` and `encoded` form of every conformance vector in
[`vectors/`](vectors/):

```bash
npm install     # one-time, pulls ajv
npm run validate
```

It exits non-zero if any sample or vector fails its expectation. Add a frame to
the appropriate `samples/` subdirectory, or a vector via `vectors/_build.mjs`, to
extend coverage.

## Error-code completeness

`check-error-codes.mjs` (`npm run check:error-codes`, or `make check-error-codes`)
asserts that every SDK maintaining an exhaustive `ServerErrorCode` enumeration
(TypeScript, Python, Swift) enumerates exactly the canonical set in
`error.schema.json` — no missing and no stray codes. Go's few convenience
constants are checked as a subset only, and the JVM SDK (which models the server
code as an open `String`) is exempt. This guards against an SDK's error enum
drifting from the normative set.
