---
id: "01kz0genj"
title: "Close the Swift SDK integration-test gap in CI"
status: completed
priority: medium
parent: "76502"
phase: critical-feedback
dependencies: []
tags: ["enhancement"]
touches: ["tooling", "sdk/swift"]
created_at: 2026-08-02
completed_at: 2026-08-02
---

# Close the Swift SDK integration-test gap in CI

## Objective

Close the behavioral-coverage hole surfaced while evaluating 76502: the Swift SDK
has full `test-sdk-swift-*` Makefile targets and a `run_sdk_swift` runner, but is
**absent from the CI integration matrix** in `.github/workflows/ci.yml` (only
protocol + TS/Python/Go/JVM rows run). Swift behavioral drift can therefore land
unnoticed. This is the "keep the behavioral matrix honest" half of the
[76502 decision](../docs/internal/decisions/2026-08-02-canonical-schema-vs-conformance-tests.md).

## Tasks

- [x] Add the three `swift × {golang, typescript, python}` rows to the `integration` matrix job in `.github/workflows/ci.yml`.
- [x] Ensure the CI runner has a Swift toolchain available (add a setup step if needed).
- [x] Verify the Swift integration suite is not missing scenarios the other SDKs cover (it currently lacks a `pool`/`rtc`/`media` integration file — note or file follow-ups for any genuine gaps).
- [x] Confirm `make check-sdk-swift` is included wherever the other `check-sdk-*` targets run.

## Implementation notes

**Swift is Apple-only, so it can't join the ubuntu matrix.** Every Swift source
file does `import Foundation` only (no `#if canImport(FoundationNetworking)`), the
transport uses `URLSessionWebSocketTask`
(`sdks/swift/Sources/StarfishClient/WebSocketTransport.swift`), and `Package.swift`
declares only Apple platforms. It cannot build on `ubuntu-latest`. Rather than add
rows to the existing `integration` job, the Swift work runs on `macos-latest`
(Swift ships with Xcode — no toolchain-setup step needed) via **two new jobs** in
`.github/workflows/ci.yml`:

- `integration-swift` — the 3 `swift-sdk × {go, ts, python}` rows, `fail-fast: false`,
  gated on the same `integration-run` trigger as the ubuntu matrix.
- `check-sdk-swift` — per-SDK compile + unit-test job (parity with `check-sdk-jvm`
  et al.), gated on a new `sdk-swift` path filter added to the `changes` job.

Also added `check-sdk-swift`/`check-sdk-swift-lite` to the Makefile `check` /
`check-lite` aggregates (Swift was the only SDK missing from them).

**Verified locally on macOS:** `make check-sdk-swift` (163 tests, 0 failures) and
`make test-sdk-swift-golang` (21 integration tests against a live Go server, 0
failures, clean teardown) both pass — these are the exact commands the two CI jobs
run.

**Coverage-gap audit.** The Swift integration target covers clock, connection,
data, messaging, multi-client, presence, session, topics (8 scenarios). Genuine
gaps vs the other SDKs:

- **pool** — Go/TS/Python all have it, Swift does not → filed as follow-up
  `01kz0h934` (Add a Swift SDK server-backed pool integration scenario).
- **resume** — only TS/Python have it (Go, JVM, Swift all lack it); a cross-SDK
  consistency item, not Swift-specific — noted, not filed.
- **rtc / media** — Swift has `RTCIntegrationTests`/`MediaIntegrationTests` but in
  the `StarfishClientTests` unit target over a fake loopback backend (the Swift SDK
  has no in-tree WebRTC stack), so they are not server-backed and not part of the
  matrix. Architectural limitation, not a CI gap — documented, not filed.

## Acceptance Criteria

- The CI integration matrix runs Swift against all three servers with `fail-fast: false`.
- Swift-specific behavioral drift now fails CI rather than passing silently.
- Any remaining Swift integration-coverage gaps are documented or captured as follow-up tasks.
