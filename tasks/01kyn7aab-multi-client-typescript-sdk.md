---
title: "Multi-client: TypeScript SDK namespace + instance"
id: "01kyn7aab"
status: pending
priority: high
effort: small
type: feature
phase: multi-client
parent: "01kwyst27"
dependencies: ["01kyn79z9"]
tags: ["multi-client", "namespace", "sdk", "typescript"]
created_at: "2026-07-28"
---

# Multi-client: TypeScript SDK namespace + instance

## Objective

Expose namespace isolation and per-instantiation sessions in the TypeScript SDK,
per protocol spec §3.5, §6.1, and the §24 SDK surface.

## Context

Depends on the TS reference server (`01kyn79z9`). The SDK must send the new
optional `namespace` in the hello and `instance` in `session/join`, and surface
the effective namespace returned in the welcome. Both fields default so existing
call sites are unaffected.

## Tasks

- [ ] Add `namespace?: string` to the `StarfishClient` constructor options; send
      it in the `client/hello` payload (default `"default"` / omit).
- [ ] Read the effective `namespace` from the welcome; expose it (e.g.
      `starfish.namespace`).
- [ ] Add `instance?: string` to `join(name, opts)`; send it in the
      `session/join` payload.
- [ ] Surface `namespace.forbidden` and `session.ambiguous_instance` as typed
      errors.
- [ ] Update TSDoc / README examples to show namespace at construction and
      `instance` on join.
- [ ] Unit tests for hello/join payload shaping and welcome namespace parsing.

## Acceptance Criteria

- Constructing with a `namespace` scopes all sessions/pools to it; omitting it
  yields `"default"`.
- `join(name, { instance })` targets a distinct session instance.
- Existing call sites (no namespace/instance) behave exactly as before.
