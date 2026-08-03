## 2026-08-03T18:51:11Z

Started implementation of synchronized scheduled delivery and hardened clock
sync in the Python SDK.

**Approach:** Mirror the TypeScript SDK at the Python SDK's existing frame
dispatch boundary, adding `exec_at` to shared header options and holding only
the three cue event kinds. Replace median clock sampling with minimum-RTT
selection, track uncertainty and drift, and manage periodic resync with the
connection lifecycle.

## 2026-08-03T18:55:26Z

Completed synchronized scheduled delivery and hardened clock sync.

**Completed:**

- [x] Added `exec_at` to publish, direct send, and broadcast options and mapped
      it to the wire-level `execAt` header.
- [x] Added receiver-side scheduling for topic messages, direct messages, and
      session broadcasts, with unsynced/past fallbacks and a five-minute cap.
- [x] Replaced median sampling with a minimum-RTT estimator using at least five
      samples, including four-timestamp support when the server supplies it.
- [x] Added uncertainty reporting, drift extrapolation, periodic resync, and
      connection-aware pause/resume behavior.
- [x] Added focused coverage for send options, timing, fallbacks, horizon caps,
      filtering, uncertainty, drift, resync, and invalid clock samples.
- [x] Passed Ruff lint, Ruff format check, and all 247 Python SDK unit tests.
