---
id: "01kz0gdtb"
title: "Author normative JSON Schema for the Starfish wire protocol"
status: completed
priority: high
parent: "76502"
phase: critical-feedback
dependencies: []
tags: ["enhancement"]
touches: ["protocol"]
created_at: 2026-08-02
completed_at: 2026-08-04
---

# Author normative JSON Schema for the Starfish wire protocol

## Objective

Fill the empty `protocol/schema/` with a machine-readable JSON Schema that is the
normative source the prose spec (`protocol/spec/starfish-v0.1.md`) references.
This is step A1 of the [76502 decision](../docs/internal/decisions/2026-08-02-canonical-schema-vs-conformance-tests.md):
schema + conformance vectors, codegen deferred.

## Tasks

- [x] Model the `{header, payload}` envelope (§4): required (`id`, `resource`, `method`, `kind`) and optional (`v`, `ts`, `session`, `from`, `to` as `string | string[]`, `topic`, `replyTo`, `delivery`, `priority`, `ttl`, `meta`) header fields. Also included `execAt`, `retain`, `retained` (§4.6/§8.4/§22.3), which the task list omitted but the spec defines.
- [x] Model `DeliveryOptions` (§5) and the `resource`/`method` vocabulary (§4.3). Resource/method kept as open strings with the known values documented as non-enforcing `$defs` (avoids false rejection of `media` and future frames).
- [x] Model the `ServerErrorCode` set (§20.2) and the error object shape `{ code, resource, message, retry, details? }` (§20.1). Enumerated all **27** codes from §20.2 (task said 26; §20.2 includes `data.invalid_subscription`, which TS/Python SDKs are missing — separate drift).
- [x] Pin the envelope version to `v: 1` — closes 76505. Schema declares `v` optional with `const: 1`; a `v: 2` frame is rejected (`samples/invalid/version-not-1.json`).
- [x] Correctly model the loose escape hatches: open `meta`, free-form `payload`, null-omission, and JVM scalar-payload wrapping — so the schema does not falsely reject valid frames. Covered by dedicated valid samples.
- [x] Add a reference from `protocol/spec/starfish-v0.1.md` and `protocol/README.md` to the schema (the README already claims "message schema definitions" exist).

## Acceptance Criteria

- `protocol/schema/` contains JSON Schema files covering the envelope, delivery, vocabulary, and error codes; it is no longer just `.gitkeep`.
- The schema declares `v: 1`, resolving 76505.
- `protocol/README.md`'s "message schema" claim now points at something real.
- Schemas validate against a hand-checked sample of real frames from each message type without false rejections.
