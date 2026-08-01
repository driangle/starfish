---
title: "Replace untyped Go SDK API fields with typed forms"
id: "01kyym6p7"
phase: mvp
status: pending
priority: medium
type: chore
tags: ["api-review", "golang", "sdk"]
created_at: "2026-08-01"
dependencies: ["01kxnr7r4"]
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

- [ ] Introduce named enum types + exported constants: `Priority`, `Reliability`,
      `Ordering` (Auth `Type` may stay a string if open-ended — decide and document)
- [ ] Use the existing `Transport` type on `DeliveryOptions.PreferTransport` and
      in the selection engine (or unexport `Transport` if not intended public)
- [ ] Remove `ShareOptions.Simulcast any`
- [ ] Change `ReconnectOptions.MaxRetries` to `int` (keep `-1` = infinite, documented)
- [ ] Convert `BaseDelay`/`MaxDelay`/`TTL` to `time.Duration` (update
      `DefaultReconnectOptions` and callers)
- [ ] Update tests and `integration/` callers

## Acceptance Criteria

- No exported option field uses `any`
- Priority/Reliability/Ordering/Transport values are expressed as named types
  with exported constants
- Durations use `time.Duration`; retry count uses `int`
- `go vet ./...` and the SDK test suite pass
