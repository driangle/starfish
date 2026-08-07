---
id: "01kz0gdyd"
title: "Add language-neutral protocol conformance-vector corpus"
status: completed
priority: high
parent: "76502"
phase: critical-feedback
dependencies: ["01kz0gdtb"]
tags: ["enhancement"]
touches: ["protocol"]
created_at: 2026-08-02
completed_at: 2026-08-04
---

# Add language-neutral protocol conformance-vector corpus

## Objective

Add a language-neutral conformance-vector corpus (`protocol/schema/vectors/*.json`):
for each message type, a canonical payload plus its exact serialized form. This is
the highest-ROI step (A2) of the [76502 decision](../docs/internal/decisions/2026-08-02-canonical-schema-vs-conformance-tests.md)
— it catches the *structural* drift class (extra/missing fields, casing, envelope
shape) that the live-server behavioral matrix structurally cannot.

## Tasks

- [x] Define a vector file format: `{ description, spec, decoded (canonical struct), encoded (exact serialized form) }` per message type. Comparison is parsed deep-equality (decided with user; `decoded`/`encoded` coincide for the JSON-only v0.1 wire). Documented in `vectors/README.md`.
- [x] Author vectors for every message type: hello/welcome, session join/leave/broadcast/connected/disconnected, topic sub/unsub/publish/message(+retained), message send/message, ack/nack, presence set/updated, data save/get/save-response + data-change **event** (`op` + `updatedBy` — guards 76523), `data.conflict` with `{ expectedVersion, actualVersion, currentData }` (guards 76524), heartbeat ping/pong, clock sync, rtc connect/offer/answer/ice. **39 vectors across 11 resources.**
- [x] Include a vector for `session.join` with `create` unset that pins the canonical serialized form (guards 76525 — `create` absent) and one asserting a local-only `transport` field is **absent** from the wire (guards 76501 — `client/hello-request.json`).
- [x] Validate every vector's `encoded` (and `decoded`) form against the JSON Schema from the parent schema task — wired into `npm run validate`.

## Acceptance Criteria

- `protocol/schema/vectors/` holds canonical vectors covering every message type in the spec.
- Each vector pins both the decoded struct and the exact serialized form.
- Vectors for the four filed drift bugs (76501, 76523, 76524, 76525) exist and encode the correct, post-fix behavior.
- Every vector's encoded form validates against the schema.
