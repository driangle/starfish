## 2026-08-03T18:21:21Z

Started implementation of synchronized scheduled delivery and hardened clock
sync in the TypeScript SDK.

**Approach:** Trace the existing outbound header construction, inbound event
dispatch, and clock-sync lifecycle against protocol §22. Then add scheduling at
the single inbound surfacing boundary, upgrade clock estimation behind the
existing public API, and cover timing behavior with deterministic fake-timer
tests.

## 2026-08-03T18:28:45Z

Completed the TypeScript SDK scheduled-delivery and hardened clock-sync work.

**Completed:**

- [x] Added `execAt` to public send options and outbound topic, direct-message,
      and broadcast headers, preserving a legitimate value of zero.
- [x] Centralized receiver scheduling across WebSocket and RTC delivery, with
      immediate unsynced/past fallback, a five-minute horizon cap, and teardown
      on disconnect.
- [x] Replaced median offsets with a minimum-RTT estimator using at least five
      samples, including optional four-timestamp response support.
- [x] Added 30-second periodic re-sync, offset drift extrapolation, and
      `clock.error` uncertainty reporting.
- [x] Added fake-timer coverage for cue surfacing, fallback, horizon capping,
      cancellation, filtering, drift, and periodic re-sync.

**Verification:** `npm run check`, `npm run lint`, and all 340 SDK tests pass;
formatting and diff checks are clean.
