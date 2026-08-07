---
id: "76500"
title: "Python server not at parity: missing Project control-plane, pluggable auth, and two handlers"
status: completed
dependencies: []
tags: ["bug"]
touches: ["server/python"]
sync_source: github
external_id: "26"
phase: critical-feedback
completed_at: 2026-08-02
---

## Summary

The Python server is a real, functional implementation but lags the Go and TypeScript servers on several protocol features, contradicting the implied parity across servers.

## Evidence

- **No Project control-plane.** Go has `project.go` / `project_store.go`; TS has `project_store.ts` + project-policy handling. Python has zero `project` references. Git history confirms Go and TS each landed a "Project control-plane model" commit with no matching python-server commit.
- **No pluggable auth seam.** TS `auth.ts` and Go `auth.go` define an `Authenticator` interface (spec §3.4). Python has no auth module and hardcodes `client.authenticated = True` at `servers/python/src/starfish_server/handler_connection.py:108` (allow-all only, no seam).
- **Missing handlers.** Python's dispatch table (`servers/python/src/starfish_server/handler.py:57-115`) omits `topic.register` / `topic.unregister` and `rtc.connected` / `rtc.disconnected`, which both Go (`handler.go:22-66`) and TS (`handler.ts:45-84`) register.

Otherwise Python has full parity on sessions, topics, messaging, broadcast, presence, shared-data ops (incl. conflict resolution), pool matchmaking, ack/nack, and clock.

## Impact

The Python server cannot be used for auth-gated or Project-scoped deployments, and clients relying on `topic.register`/RTC connected-disconnected notifications behave differently against it. Either close the gap or document Python as a reduced-scope reference (see also #7).

## Suggested fix

- Add the Project control-plane (store + resolution) to the Python server.
- Introduce an `Authenticator` seam mirroring Go/TS, replacing the hardcoded `authenticated = True`.
- Register the missing `topic.register/unregister` and `rtc.connected/disconnected` handlers.

---
Source: https://github.com/driangle/starfish/issues/26
