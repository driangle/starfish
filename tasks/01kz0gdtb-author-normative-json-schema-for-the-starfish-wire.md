---
id: "01kz0gdtb"
title: "Author normative JSON Schema for the Starfish wire protocol"
status: pending
priority: high
parent: "76502"
phase: critical-feedback
dependencies: []
tags: ["enhancement"]
created_at: 2026-08-02
---

# Author normative JSON Schema for the Starfish wire protocol

## Objective

Fill the empty `protocol/schema/` with a machine-readable JSON Schema that is the
normative source the prose spec (`protocol/spec/starfish-v0.1.md`) references.
This is step A1 of the [76502 decision](../docs/internal/decisions/2026-08-02-canonical-schema-vs-conformance-tests.md):
schema + conformance vectors, codegen deferred.

## Tasks

- [ ] Model the `{header, payload}` envelope (§4): required (`id`, `resource`, `method`, `kind`) and optional (`v`, `ts`, `session`, `from`, `to` as `string | string[]`, `topic`, `replyTo`, `delivery`, `priority`, `ttl`, `meta`) header fields.
- [ ] Model `DeliveryOptions` (§5) and the `resource`/`method` vocabulary (§4.3).
- [ ] Model the 26-code `ServerErrorCode` set (§20.2) and the error object shape `{ code, resource, message, retry, details? }` (§20.1).
- [ ] Pin the envelope version to `v: 1` — closes 76505 (the spec/SDK `v:2` vs `v:1` inconsistency).
- [ ] Correctly model the loose escape hatches: open `meta`, free-form `payload`, null-omission, and JVM scalar-payload wrapping — so the schema does not falsely reject valid frames.
- [ ] Add a reference from `protocol/spec/starfish-v0.1.md` and `protocol/README.md` to the schema (the README already claims "message schema definitions" exist).

## Acceptance Criteria

- `protocol/schema/` contains JSON Schema files covering the envelope, delivery, vocabulary, and error codes; it is no longer just `.gitkeep`.
- The schema declares `v: 1`, resolving 76505.
- `protocol/README.md`'s "message schema" claim now points at something real.
- Schemas validate against a hand-checked sample of real frames from each message type without false rejections.
