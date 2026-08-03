## 2026-08-03T19:44:36Z

Started implementation of `execAt` preservation in the Go server.

**Approach:** Mirror the existing TypeScript behavior by adding an optional numeric
field to the Go frame header, carrying it into each rewritten delivery frame, and
covering valid, absent, and malformed values with integration/handler tests.

**Next:** Inspect frame decoding and the three delivery handlers, then implement
the smallest compatible change and run the full Go verification suite.

## 2026-08-03T19:46:22Z

Completed `execAt` support for Go message delivery.

**Completed:**

- [x] Added optional `Header.ExecAt` as `*int64` with `omitempty`.
- [x] Preserved the pointer when rewriting topic, direct-message, and broadcast events.
- [x] Added integration assertions for all three round trips.
- [x] Added a websocket-level malformed string test proving it returns
      `protocol.invalid_frame`.
- [x] Verified `gofmt -l .`, `go vet ./...`, `go build ./...`, `go test ./...`,
      and `git diff --check` all pass.

**Decision:** Left the optional four-timestamp clock sync enhancement out of
scope; it is independent of the required delivery preservation behavior.

**Open items:** None.
