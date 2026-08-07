---
title: "Multi-client: Go SDK namespace + instance"
id: "01kyn7adr"
status: completed
priority: high
effort: small
type: feature
phase: mvp
parent: "01kwyst3n"
dependencies: ["01kyn79z9"]
tags: ["multi-client", "namespace", "sdk", "golang"]
touches: ["sdk/golang"]
created_at: "2026-07-28"
completed_at: 2026-07-29
---

# Multi-client: Go SDK namespace + instance

## Objective

Expose namespace isolation and per-instantiation sessions in the Go SDK, per
protocol spec §3.5 and §6.1.

## Context

Depends on the TS reference server (`01kyn79z9`). Add the optional `namespace`
to the hello and `instance` to `session/join`; surface the effective namespace
from the welcome. Both default so existing usage is unaffected.

## Tasks

- [x] Add `ClientOptions.Namespace`; send it in the `client/hello` payload
      (omitted when unset; server defaults to `"default"`). Not resent on resume.
- [x] Parse the effective `namespace` from the welcome (`WelcomePayload.Namespace`);
      store it and expose `Client.Namespace()` (updated on fresh + resume handshakes).
- [x] Add `JoinOptions.Instance`; send it in the `session/join` payload only when set.
- [x] Map `namespace.forbidden` and `session.ambiguous_instance` to typed errors —
      handled centrally: `ParseWelcome` and `sendAndWait` already return
      `*StarfishError` keyed by `error.code`, so both surface without special code.
- [x] Doc comments on `ClientOptions.Namespace`, `JoinOptions.Instance`, and
      `Client.Namespace()` (README is a stub; godoc is the API doc).
- [x] Unit tests: `handshake_test.go` (hello namespace present/omitted, welcome
      parse) + `session_test.go` (`joinPayload` instance present/omitted/nil). 6 new.

## Acceptance Criteria

- Setting `Namespace` scopes all sessions/pools; omitting it yields `"default"`.
- Joining with an `instance` targets a distinct session instance.
- Existing call sites behave exactly as before.
