---
title: "Replace untyped Go SDK API fields with typed forms"
id: "01kyym6p7"
phase: mvp
status: completed
priority: medium
type: chore
tags: ["api-review", "golang", "sdk"]
touches: ["sdk/golang", "bridge"]
created_at: "2026-08-01"
dependencies: ["01kxnr7r4"]
completed_at: 2026-08-01
---

# Replace untyped Go SDK API fields with typed forms

## Objective

Many exported option fields in the Go SDK (`sdks/golang/starfish/`) are bare
`string`, `any`, or wrong-scalar types, so callers can't discover valid values
and can't get compile-time safety. `data.go` already models enums the right way
(`DataScope`/`DataOp` named types + constants) — bring the rest of the surface up
to that standard. Source: API review of task `01kxnr7r4`.

## Problems

- **Bare-`string` enums** with no discoverable value set:
  - `SendOptions.Priority` (`messaging.go:11`), `HeaderOptions.Priority`
    (`types.go:57`), `PublishOptions.Priority` (`topics.go:88-93`)
  - `DeliveryOptions.Reliability`, `.Ordering`, `.PreferTransport` (`types.go:46-48`)
  - `AuthOptions.Type` (`types.go:71`)
- **Defined-but-unused type:** a `Transport` type exists (`transport.go:4`) but
  `DeliveryOptions.PreferTransport` is a raw string, and `selectTransport`
  compares string literals (`transport.go:52-66`).
- **`ShareOptions.Simulcast any`** (`media_types.go:27`) — exported `any` field,
  confirmed entirely unused (reserved for a future SFU). Remove it (CLAUDE.md
  discourages "just in case" code); reintroduce with a concrete type in the SFU
  phase.
- **Wrong scalar types:**
  - `ReconnectOptions.MaxRetries float64` (`types.go:78`) → `int`
  - `BaseDelay`/`MaxDelay int` milliseconds (`types.go:79-80`) → `time.Duration`
  - `TTL *int64` with no documented unit (`messaging.go`, `types.go`) →
    `time.Duration` (or a `…Millis` name)

## Tasks

- [x] Introduce named enum types + exported constants: `Priority`
      (low/normal/high/critical), `Reliability` (reliable/unreliable/latest),
      `Ordering` (ordered/unordered), all in `types.go`. Auth `Type` kept a plain
      string (open server-defined set) with a doc comment saying so.
- [x] Use the existing `Transport` type on `DeliveryOptions.PreferTransport` and
      throughout the selection engine; added `TransportAuto` for the default hint.
- [x] Remove `ShareOptions.Simulcast any`
- [x] Change `ReconnectOptions.MaxRetries` to `int` (kept `-1` = infinite, documented)
- [x] Convert `BaseDelay`/`MaxDelay`/`TTL` to `time.Duration`. Reconnect delays are
      pure client config (dropped their vestigial wire json tags). Option `TTL`
      (`SendOptions`/`PublishOptions`) is a `time.Duration` converted to
      millisecond `*int64` at the wire boundary via a `ttlMillis` helper; the
      wire-facing `Header.TTL` stays `*int64` ms (documented).
- [x] Update tests and `integration/` callers; also updated the `bridge` module
      (`starfish.Reliability(...)` / `starfish.Transport(...)` conversions at the
      CLI-flag boundary)
- [x] Bonus: removed the dead, entirely-unused exported `HeaderOptions` type

## Acceptance Criteria

- No exported option field uses `any`
- Priority/Reliability/Ordering/Transport values are expressed as named types
  with exported constants
- Durations use `time.Duration`; retry count uses `int`
- `go vet ./...` and the SDK test suite pass
