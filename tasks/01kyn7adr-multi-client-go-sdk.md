---
title: "Multi-client: Go SDK namespace + instance"
id: "01kyn7adr"
status: pending
priority: high
effort: small
type: feature
phase: multi-client
parent: "01kwyst3n"
dependencies: ["01kyn79z9"]
tags: ["multi-client", "namespace", "sdk", "golang"]
created_at: "2026-07-28"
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

- [ ] Add a `Namespace` client option; send it in the `client/hello` payload
      (default `"default"` / omit).
- [ ] Parse the effective `namespace` from the welcome; expose it on the client.
- [ ] Add an `instance` option to Join; send it in the `session/join` payload.
- [ ] Map `namespace.forbidden` and `session.ambiguous_instance` to typed errors.
- [ ] Update doc comments / examples.
- [ ] Unit tests for hello/join payload shaping and welcome namespace parsing.

## Acceptance Criteria

- Setting `Namespace` scopes all sessions/pools; omitting it yields `"default"`.
- Joining with an `instance` targets a distinct session instance.
- Existing call sites behave exactly as before.
