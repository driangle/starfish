## 2026-08-03T20:01:36Z

Started implementation of synchronized scheduled delivery and hardened clock
sync in the Swift SDK.

**Approach:** Mirror the TypeScript SDK's protocol behavior: add `execAt` to
the shared send options and wire header, route inbound cue events through a
bounded scheduler, and upgrade `Clock` to minimum-RTT sampling with uncertainty,
drift extrapolation, and connection-aware periodic re-sync.

**Initial findings:** The Swift clock still uses a median offset estimator and
has no synchronization state or uncertainty. Inbound WS and RTC frames converge
at `StarfishClient.dispatchFrame`, which is the appropriate scheduling boundary.

## 2026-08-03T20:05:56Z

Completed the Swift implementation.

**Completed:**

- [x] Added wire-compatible `execAt` options for publish, send, and broadcast.
- [x] Added bounded receiver scheduling across WebSocket and RTC delivery, with
  immediate fallback for unsynchronized clocks and past cues.
- [x] Replaced median estimation with at-least-five-sample minimum-RTT filtering,
  four-timestamp support, uncertainty reporting, drift extrapolation, and
  connection-aware 30-second re-sync.
- [x] Added tests for all send surfaces, scheduled timing, immediate fallback,
  minimum-RTT filtering, uncertainty, and drift.

**Verification:** `swift build` passed. `swift test` passed 205 tests with 0
failures (41 environment-dependent integration tests skipped because
`STARFISH_SERVER_URL` is not set).

**Open items:** None.
