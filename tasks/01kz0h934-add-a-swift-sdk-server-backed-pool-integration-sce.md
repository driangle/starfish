---
id: "01kz0h934"
title: "Add a Swift SDK server-backed pool integration scenario"
status: pending
priority: medium
parent: "76502"
phase: critical-feedback
dependencies: []
tags: ["enhancement"]
created_at: 2026-08-02
---

# Add a Swift SDK server-backed pool integration scenario

## Objective

Close the one genuine behavioral-coverage gap surfaced while wiring the Swift SDK
into the CI integration matrix (task `01kz0genj`): the Swift integration suite
(`sdks/swift/integration/`, run via `swift test --filter StarfishIntegrationTests`)
has **no pool/matchmaking scenario**, while all three of the Go, TypeScript, and
Python SDKs do. Pool is the widest cross-SDK-covered scenario Swift is missing, so
Swift-specific pool/matchmaking drift can land unnoticed even now that Swift runs
in the matrix.

Reference suites to port from:
- `sdks/typescript/integration/pool.test.ts` (+ `pool-helpers.ts`, `pool-errors.test.ts`)
- `sdks/python/integration/test_pool.py` (+ `pool_helpers.py`)
- `sdks/golang/integration/pool_test.go`

The TS suite covers auto (FIFO + attribute filters), claim, mutual, propose
(accept/reject), and delegated matchmaking modes — scope the Swift port to the
modes the Swift `Pool` API (`sdks/swift/Sources/StarfishClient/Pool.swift`) actually
supports.

Note: the TS/Python pool suites provision a Project via the server control-plane
API (see the `STARFISH_MGMT_KEY` handling in
`scripts/run-sdk-integration-tests.sh:59-70`, which only exports it for the
TypeScript server). Confirm which servers the Swift pool scenario can run against
and gate/skip accordingly, mirroring the existing helpers.

## Tasks

- [ ] Add a `PoolIntegrationTests.swift` to `sdks/swift/integration/` covering the
      matchmaking modes the Swift `Pool` API supports, mirroring the TS/Python/Go suites.
- [ ] Reuse/extend `sdks/swift/integration/IntegrationSupport.swift` for any pool
      provisioning/roster helpers (analogous to `pool-helpers.ts` / `pool_helpers.py`).
- [ ] Ensure the new tests are picked up by the `StarfishIntegrationTests` target and
      pass against every server the pool suite supports (`make test-sdk-swift-golang`,
      `-typescript`, `-python`).
- [ ] Skip gracefully (like the existing `STARFISH_SERVER_URL`-gated tests) when a
      server lacks the control-plane provisioning the scenario needs.

## Acceptance Criteria

- The Swift integration suite includes a pool/matchmaking scenario at parity with
  the other SDKs' pool coverage (for the modes Swift supports).
- The scenario runs in the CI `integration-swift` job against the applicable servers.

## Out of scope / separately tracked

- **resume**: only the TypeScript and Python SDKs have a resume integration test
  (Go, JVM, and Swift all lack it) — a cross-SDK consistency item, not a
  Swift-specific gap; not filed here.
- **rtc / media**: the Swift SDK has no in-tree WebRTC stack, so its `RTCIntegrationTests`
  / `MediaIntegrationTests` (in the `StarfishClientTests` unit target) exercise a
  fake loopback backend rather than a live server. A server-backed rtc/media
  scenario would require a real WebRTC implementation first — an architectural
  limitation, not a CI wiring gap.
