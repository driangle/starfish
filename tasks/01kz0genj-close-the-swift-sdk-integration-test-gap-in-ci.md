---
id: "01kz0genj"
title: "Close the Swift SDK integration-test gap in CI"
status: pending
priority: medium
parent: "76502"
phase: critical-feedback
dependencies: []
tags: ["enhancement"]
created_at: 2026-08-02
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

- [ ] Add the three `swift × {golang, typescript, python}` rows to the `integration` matrix job in `.github/workflows/ci.yml`.
- [ ] Ensure the CI runner has a Swift toolchain available (add a setup step if needed).
- [ ] Verify the Swift integration suite is not missing scenarios the other SDKs cover (it currently lacks a `pool`/`rtc`/`media` integration file — note or file follow-ups for any genuine gaps).
- [ ] Confirm `make check-sdk-swift` is included wherever the other `check-sdk-*` targets run.

## Acceptance Criteria

- The CI integration matrix runs Swift against all three servers with `fail-fast: false`.
- Swift-specific behavioral drift now fails CI rather than passing silently.
- Any remaining Swift integration-coverage gaps are documented or captured as follow-up tasks.
