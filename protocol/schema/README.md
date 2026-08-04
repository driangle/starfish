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
checks both:

```bash
npm install     # one-time, pulls ajv
npm run validate
```

It exits non-zero if any sample fails its expectation. Add a frame to the
appropriate `samples/` subdirectory to extend coverage.
