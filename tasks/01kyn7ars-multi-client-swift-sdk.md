---
title: "Multi-client: Swift SDK namespace + instance"
id: "01kyn7ars"
status: completed
priority: medium
effort: small
type: feature
phase: mvp
parent: "01kx31rc3"
dependencies: ["01kyn79z9"]
tags: ["multi-client", "namespace", "sdk", "swift"]
touches: ["sdk/swift"]
created_at: "2026-07-28"
completed_at: 2026-07-29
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

- [x] Add `StarfishClientOptions.namespace`; send it in the `client/hello` payload
      (omitted when unset; server defaults to `"default"`). Not resent on resume.
- [x] Parse the effective `namespace` from the welcome (`Connection.namespace`);
      expose `StarfishClient.namespace`.
- [x] Add `JoinOptions.instance`; send it in the `session/join` payload only when set.
- [x] Map `namespace.forbidden` and `session.ambiguous_instance` to typed errors —
      handled centrally: `PendingRequests` throws `StarfishError` from any error
      frame (welcome + join responses), so both surface without special code.
- [x] Doc comments on `StarfishClientOptions.namespace`, `JoinOptions.instance`,
      `Connection.namespace`, `StarfishClient.namespace`; README gains a Namespaces
      section.
- [x] Unit tests: `ConnectionTests` (hello namespace present/omitted + welcome echo
      via `MockWebSocketTransport`) + `SessionTests` (join instance present/omitted).
      4 new.

## Acceptance Criteria

- Setting `namespace` scopes all sessions/pools; omitting it yields `"default"`.
- Joining with an `instance` targets a distinct session instance.
- Existing call sites behave exactly as before.
