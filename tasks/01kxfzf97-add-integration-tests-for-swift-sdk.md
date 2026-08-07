---
id: "01kxfzf97"
title: "Add integration tests for Swift SDK"
status: completed
priority: medium
dependencies: []
tags: ["sdk", "swift", "testing"]
touches: ["sdk/swift", "server/golang", "server/typescript", "server/python", "tooling"]
created_at: 2026-07-14
completed_at: 2026-07-25
---

# Add integration tests for Swift SDK

## Objective

Close the last gap in the SDK/server test matrix: give the Swift SDK an
end-to-end integration suite that runs a real client against a live server,
mirroring the Go (`sdks/golang/integration/`) and Python
(`sdks/python/integration/`) suites, and wire it into the shared runner script
and Makefile.

## Tasks

- [x] Add a `StarfishIntegrationTests` SwiftPM test target under `sdks/swift/integration/`, guarded by `STARFISH_SERVER_URL` (skips when unset)
- [x] Cover the WS-based domains: connection, session, messaging, presence, topics, data, clock
- [x] Wire into `scripts/run-sdk-integration-tests.sh` (`swift` SDK) and the Makefile (`test-sdk-swift-{golang,typescript,python}` + `test-sdk-swift`, added to `test-sdk`)
- [x] Fix interop bugs the tests exposed: strip the non-spec `{data:...}` payload envelope from messaging/topics/presence sends; fix the `client.hello` handshake crash when `auth.token` is nil
- [x] Verify green against the Go, TypeScript, and Python servers; no regression in unit tests or the Go SDK suite

RTC/media integration is intentionally out of scope — Swift RTC needs an injected
native WebRTC factory (none bundled), so those tests can't run in the shared CI script.

## Acceptance Criteria

- `cd sdks/swift && swift test` passes; integration tests skip when `STARFISH_SERVER_URL` is unset
- `make test-sdk-swift-golang`, `-typescript`, and `-python` all pass
- Swift messaging/topics/presence payloads match the protocol spec (raw object, no `data` envelope)
