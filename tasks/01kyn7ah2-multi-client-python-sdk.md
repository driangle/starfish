---
title: "Multi-client: Python SDK namespace + instance"
id: "01kyn7ah2"
status: completed
priority: medium
effort: small
type: feature
phase: mvp
parent: "01kwyst2r"
dependencies: ["01kyn79z9"]
tags: ["multi-client", "namespace", "sdk", "python"]
touches: ["sdk/python"]
created_at: "2026-07-28"
completed_at: 2026-07-29
---

# Multi-client: Python SDK namespace + instance

## Objective

Expose namespace isolation and per-instantiation sessions in the Python SDK, per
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
- [x] Map `namespace.forbidden` and `session.ambiguous_instance` to exceptions —
      handled centrally: `PendingRequests` raises `StarfishError(code=…)` on any
      error frame (welcome and join responses), so both surface without special code.
- [x] Docstrings on `StarfishClientOptions.namespace`, `JoinOptions.instance`, and
      `StarfishClient.namespace`; README gains a Namespaces section (and its
      quick-start `url` bug fixed to `server`).
- [x] Unit tests: `test_connection_handshake.py` (hello namespace present/omitted +
      welcome echo) + `test_session.py` (join instance present/omitted). 4 new.

## Acceptance Criteria

- Setting `namespace` scopes all sessions/pools; omitting it yields `"default"`.
- Joining with an `instance` targets a distinct session instance.
- Existing call sites behave exactly as before.
