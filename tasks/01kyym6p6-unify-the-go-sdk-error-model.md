---
title: "Unify the Go SDK error model"
id: "01kyym6p6"
phase: mvp
status: pending
priority: high
type: chore
tags: ["api-review", "golang", "sdk", "errors"]
created_at: "2026-08-01"
dependencies: ["01kxnr7r4"]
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

- [ ] Rename the wire codes to a typed set that doesn't imply `error`:
      `type ErrorCode string` with `Code*` names (`CodeProjectForbidden`, …)
- [ ] Rename `StarfishError` → `Error`
- [ ] Add `func (e *Error) Is(target error) bool` matching on `Code`
- [ ] Declare package-level sentinels
      (`var ErrProjectForbidden = &Error{Code: CodeProjectForbidden}`, …) so
      `errors.Is` works as callers expect
- [ ] Return the `error` interface (not `*Error`) from `ParseWelcome` and
      `ParseErrorPayload`; update callers to `errors.As`
- [ ] Promote common checkable conditions (not-connected, request timeout,
      no-peer, channel-closed) to exported sentinels
- [ ] Wrap currently-bare RTC/media errors with `%w` and operation context
- [ ] Update tests and any callers in `integration/`

## Acceptance Criteria

- `errors.Is(err, starfish.ErrProjectForbidden)` compiles and works through
  wrapping (`RequestError` → `Error`)
- No public function returns a concrete `*Error`; all return the `error` interface
- No package-name stutter remains (`starfish.Error`, not `starfish.StarfishError`)
- `go vet ./...` and the SDK test suite pass
