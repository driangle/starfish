## 2026-08-03T17:26:42Z

Started the JVM shared-data subscription implementation.

**Approach:** Match the established Swift and Python cross-SDK API with
`DataSubscribeOptions`, additive exact-key/prefix subscriptions, empty unsubscribe
as clear-all, local defensive filtering, and best-effort replay when a connection
becomes active after reconnect/resume.

**Initial findings:** The JVM module already routes all `data/changed` events to
global and exact-key flows, but has no subscription state or protocol methods.

## 2026-08-03T17:34:00Z

Completed the shared-data subscription API and verification.

**Completed:**

- [x] Added `DataSubscribeOptions`, `dataSubscribe`, and `dataUnsubscribe`.
- [x] Added spec-shaped subscription frames and exact-key/prefix filtering.
- [x] Added best-effort subscription replay after reconnect/resume.
- [x] Added tests for the envelope, exact keys, prefixes, selective unsubscribe,
  clear-all/firehose restoration, and reconnect replay.
- [x] Corrected the receive-loop boundary so socket closure triggers reconnect;
  previously the transport failure was swallowed as if it were malformed JSON.

**Verification:** `./gradlew ktlintFormat test` passes (56 tests).

**Open items:** None.
