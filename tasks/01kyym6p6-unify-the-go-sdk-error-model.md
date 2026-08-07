---
title: "Unify the Go SDK error model"
id: "01kyym6p6"
phase: mvp
status: completed
priority: high
type: chore
tags: ["api-review", "golang", "sdk", "errors"]
touches: ["sdk/golang"]
created_at: "2026-08-01"
dependencies: ["01kxnr7r4"]
completed_at: 2026-08-01
---

# Unify the Go SDK error model

## Objective

The Go SDK (`sdks/golang/starfish/`) mixes four error strategies for similar
conditions, and none of the caller-facing matching works with `errors.Is`. This
is the only API-review finding that breaks idiomatic caller code, so it is the
first follow-up. Source: API review of task `01kxnr7r4`.

## Problems

- **`Err*` constants are `string`, not `error`** (`errors.go:12-29`). The `Err`
  prefix implies a sentinel `error` for `errors.Is`, but these are wire-code
  strings — `errors.Is(err, starfish.ErrProjectForbidden)` does not compile.
- **`StarfishError` has no `Is` and no sentinels** (`errors.go:31-42`). No
  supported way to match "an error with code X" through wrapping.
- **`StarfishError` stutters** — rename to `starfish.Error` (or `ProtocolError`).
- **Concrete error types returned instead of `error`:** `ParseWelcome`
  (`handshake.go:109`) returns `*StarfishError`; `ParseErrorPayload`
  (`errors.go:59`) returns `*StarfishError`. Invites the typed-nil-in-interface
  trap and couples callers to the concrete type.
- **Ad-hoc `fmt.Errorf` where sentinels belong:** not-connected
  (`connection.go:97`), request timeout (`connection.go:120`), invalid group size
  (`pool_enter.go:23`), RTC no-peer / channel-closed (`rtc.go:178,184,250`).
  Sibling code already uses sentinels (`ErrRTCNotEnabled`, `errEmptyGroups`), so
  the split is asymmetric.
- **Bare unwrapped pass-through errors** (`rtc.go:106-113,230-234`;
  `rtc_pion.go:26-28,142-145`; `media.go:48,62`; `media_publication.go:39`).
- Minor: manual `"starfish:"` prefix on wrapped error strings is redundant with
  `%w` context (handled in the polish task `01kyym6y4`).

## Tasks

- [x] Rename the wire codes to a typed set that doesn't imply `error`:
      `type ErrorCode string` with `Code*` names (`CodeProjectForbidden`, …)
- [x] Rename `StarfishError` → `Error`
- [x] Add `func (e *Error) Is(target error) bool` matching on `Code`
- [x] Declare package-level sentinels
      (`var ErrProjectForbidden = &Error{Code: CodeProjectForbidden}`, …) so
      `errors.Is` works as callers expect
- [x] Return the `error` interface (not `*Error`) from `ParseWelcome` and
      `ParseErrorPayload`; update callers to `errors.As`
- [x] Promote common checkable conditions (not-connected, request timeout,
      no-peer, channel-closed) to exported sentinels — `ErrNotConnected`,
      `ErrRequestTimeout` (connection), `ErrRTCNoSession`, `ErrNoRTCPeer`,
      `ErrRTCChannelClosed` (RTC; also exported the previously-unexported
      `errRTCNoSession`)
- [x] Wrap currently-bare RTC errors with `%w` and operation context. **Media
      pass-through wrapping (`media.go`, `media_publication.go`) is deferred to
      the dedicated media task `01kyym6p8`**, which owns that file set and notes
      the coordination.
- [x] Update tests and callers in `integration/` (rewrote the pool policy test to
      use `errors.Is` against `ErrPoolPolicyNotFound`)

## Acceptance Criteria

- `errors.Is(err, starfish.ErrProjectForbidden)` compiles and works through
  wrapping (`RequestError` → `Error`)
- No public function returns a concrete `*Error`; all return the `error` interface
- No package-name stutter remains (`starfish.Error`, not `starfish.StarfishError`)
- `go vet ./...` and the SDK test suite pass
