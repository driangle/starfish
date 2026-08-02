---
id: "01kz0gdyd"
title: "Add language-neutral protocol conformance-vector corpus"
status: pending
priority: high
parent: "76502"
phase: critical-feedback
dependencies: ["01kz0gdtb"]
tags: ["enhancement"]
created_at: 2026-08-02
---

# Add language-neutral protocol conformance-vector corpus

## Objective

Add a language-neutral conformance-vector corpus (`protocol/schema/vectors/*.json`):
for each message type, a canonical payload plus its exact serialized form. This is
the highest-ROI step (A2) of the [76502 decision](../docs/internal/decisions/2026-08-02-canonical-schema-vs-conformance-tests.md)
— it catches the *structural* drift class (extra/missing fields, casing, envelope
shape) that the live-server behavioral matrix structurally cannot.

## Tasks

- [ ] Define a vector file format: `{ description, decoded (canonical struct), encoded (exact serialized bytes/JSON string) }` per message type.
- [ ] Author vectors for every message type: hello, session join/leave/broadcast, topic sub/unsub/publish, message send, ack/nack, presence, data save/get + data-change **event** (must include `op` and `updatedBy` — guards 76523), error frames for representative `ServerErrorCode`s incl. `data.conflict` with `{ expectedVersion, actualVersion, currentData }` (guards 76524), heartbeat/clock, rtc offer/answer/ice.
- [ ] Include a vector for `session.join` with `create` unset that pins the canonical serialized form (guards 76525) and one asserting a local-only `transport` field is **absent** from the wire (guards 76501).
- [ ] Validate every vector's `encoded` form against the JSON Schema from the parent schema task.

## Acceptance Criteria

- `protocol/schema/vectors/` holds canonical vectors covering every message type in the spec.
- Each vector pins both the decoded struct and the exact serialized form.
- Vectors for the four filed drift bugs (76501, 76523, 76524, 76525) exist and encode the correct, post-fix behavior.
- Every vector's encoded form validates against the schema.
