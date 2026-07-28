---
title: "Multi-client: Swift SDK namespace + instance"
id: "01kyn7ars"
status: pending
priority: medium
effort: small
type: feature
phase: multi-client
parent: "01kx31rc3"
dependencies: ["01kyn79z9"]
tags: ["multi-client", "namespace", "sdk", "swift"]
created_at: "2026-07-28"
---

# Multi-client: Swift SDK namespace + instance

## Objective

Expose namespace isolation and per-instantiation sessions in the Swift SDK, per
protocol spec §3.5 and §6.1.

## Context

Depends on the TS reference server (`01kyn79z9`). Add the optional `namespace`
to the hello and `instance` to `session/join`; surface the effective namespace
from the welcome. Both default so existing usage is unaffected.

## Tasks

- [ ] Add a `namespace` client option; send it in the `client/hello` payload
      (default `"default"` / omit).
- [ ] Parse the effective `namespace` from the welcome; expose it on the client.
- [ ] Add an `instance` parameter to the join API; send it in the `session/join`
      payload.
- [ ] Map `namespace.forbidden` and `session.ambiguous_instance` to typed errors.
- [ ] Update doc comments / examples.
- [ ] Unit tests for hello/join payload shaping and welcome namespace parsing.

## Acceptance Criteria

- Setting `namespace` scopes all sessions/pools; omitting it yields `"default"`.
- Joining with an `instance` targets a distinct session instance.
- Existing call sites behave exactly as before.
