---
title: "Align SDK integration tests with protocol test coverage"
id: "01kxjcjrd"
phase: mvp
status: completed
priority: medium
type: chore
tags: ["testing", "sdk"]
touches: ["sdk/typescript", "sdk/python", "server/golang", "server/typescript"]
created_at: "2026-07-15"
completed_at: 2026-08-07
---

# Align SDK integration tests with protocol test coverage

## Objective

The SDK integration tests (TypeScript and Python) are missing several features that are covered in the protocol-level tests. Align SDK test coverage so both SDKs exercise the same protocol features.

## Tasks

- [x] Add `set.add` / `set.remove` data operation tests to both SDKs
- [x] Add `list.add` / `list.remove` data operation tests to both SDKs
- [x] Add `delete` data operation tests to both SDKs
- [x] Add `self`-scoped data tests (write self-scoped, verify other client can't read it)
- [x] Add `topic.peers` subscription map tests to both SDKs
- [~] Add `ping`/`pong` or heartbeat tests to both SDKs (if exposed in SDK API) — SKIPPED: heartbeat is internal (private timer sending `heartbeat/ping`); no public `ping()`/`pong()` method or event on either client.
- [~] Add RTC signaling tests (offer/answer/ice relay) to both SDKs (if SDK supports it) — Python already covered by existing `test_rtc.py` (real aiortc peers through the relay); TS SKIPPED: the TS SDK bundles no WebRTC impl and raw offer/answer/ice relay is not exposed publicly.
- [x] Add error handling tests (session.not_found, client.not_found) to both SDKs

## Acceptance Criteria

- Both TypeScript and Python SDK integration tests cover: set ops, list ops, delete, self-scope, topic.peers, and error paths
- SDK test coverage is comparable to the protocol-level test suite
- All new tests pass against both Go and TypeScript servers
