## 2026-08-03T19:48:44Z

Started implementation of scheduled delivery and hardened clock sync in the Go SDK.

**Approach:** Compare the existing Go clock/event pipeline with the completed
TypeScript SDK behavior and protocol §22, then add the smallest API-compatible
send options and receiver scheduling layer before replacing the estimator and
adding deterministic clock tests.

**Next:** Map frame ingress, public messaging APIs, clock state, and TypeScript
reference constants/algorithms.

## 2026-08-03T19:54:14Z

Completed scheduled delivery and hardened clock synchronization for the Go SDK.

**Completed:**

- [x] Added optional `ExecAt` pointers to publish/send/broadcast options and the
      wire header, including zero-value preservation.
- [x] Added a shared WebSocket/RTC receiver scheduler for topic, direct-message,
      and broadcast events, with immediate unsynced/late fallback and a
      five-minute hold cap.
- [x] Replaced median estimation with at least five samples and minimum-RTT
      filtering, including four-timestamp calculation when the server provides it.
- [x] Added 30-second periodic re-sync, pause/resume around disconnects, offset
      drift extrapolation, and public `ClockError()` uncertainty.
- [x] Added deterministic tests for scheduling, fallback, option encoding,
      minimum-RTT filtering, uncertainty, drift, and periodic timer lifecycle.
- [x] Documented the scheduled send APIs and hardened clock values in the Go SDK README.
- [x] Verified `gofmt -l .`, `go vet ./...`, `go build ./...`, `go test ./...`,
      `go test -race ./starfish`, and `git diff --check` pass.

**Decision:** A welcome timestamp seeds `ClockNow()` but does not count as a
filtered synchronization round; this guarantees scheduled frames degrade to
arrival delivery until clock uncertainty has actually been measured.

**Open items:** None.
