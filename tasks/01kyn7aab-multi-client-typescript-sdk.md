---
title: "Multi-client: TypeScript SDK namespace + instance"
id: "01kyn7aab"
status: completed
priority: high
effort: small
type: feature
phase: mvp
parent: "01kwyst27"
dependencies: ["01kyn79z9"]
tags: ["multi-client", "namespace", "sdk", "typescript"]
touches: ["sdk/typescript"]
created_at: "2026-07-28"
completed_at: 2026-07-29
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

- [x] Add `namespace?: string` to `StarfishClientOptions`; send it in the
      `client/hello` payload (omitted when unset — the frame validator rejects
      `undefined`, and the server defaults to `"default"`). Not resent on resume.
- [x] Read the effective `namespace` from the welcome (`Connection.namespace`);
      expose it as `client.namespace`.
- [x] Add `instance?: string` to `JoinOptions`; send it in the `session/join`
      payload only when provided.
- [x] Surface `namespace.forbidden` and `session.ambiguous_instance` as typed
      errors — handled centrally by `PendingRequests` (welcome/join error frames
      reject with `StarfishError.code`); verified in `connection.test.ts`.
- [x] Update TSDoc (on `StarfishClientOptions` / `JoinOptions` / getters) and
      README with namespace-at-construction + `instance`-on-join examples.
- [x] Unit tests: `connection.test.ts` (hello namespace, welcome echo, override,
      deny) + `session.test.ts` (instance present/omitted). 6 new tests.

## Acceptance Criteria

- Constructing with a `namespace` scopes all sessions/pools to it; omitting it
  yields `"default"`.
- `join(name, { instance })` targets a distinct session instance.
- Existing call sites (no namespace/instance) behave exactly as before.
