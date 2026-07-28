---
title: "Multi-client: namespace isolation + instance conformance tests"
id: "01kyn7awx"
status: pending
priority: high
effort: medium
type: feature
phase: multi-client
dependencies: ["01kyn79z9", "01kyn7a52", "01kyn7aab", "01kyn7adr", "01kyn7ah2", "01kyn7ars"]
tags: ["multi-client", "namespace", "testing", "integration"]
created_at: "2026-07-28"
---

# Multi-client: namespace isolation + instance conformance tests

## Objective

Verify namespace isolation and per-instantiation session identity end-to-end
across the SDK/server matrix, per protocol spec §3.5, §6.1, and §25 rule 10.

## Context

Depends on both reference servers (`01kyn79z9`, `01kyn7a52`) and all four SDKs
(`01kyn7aab`, `01kyn7adr`, `01kyn7ah2`, `01kyn7ars`). Extends the existing
integration-test suites (see `tasks/01kx1wgtc-*` and siblings) with multi-client
scenarios rather than adding a parallel harness.

## Tasks

- [ ] Isolation: two clients in different namespaces joining the same session
      name do NOT see each other (distinct sessions, presence, data stores).
- [ ] Instancing: two clients with the same name but different `instance` do NOT
      merge; same `(namespace, name, instance)` triple DOES merge.
- [ ] Backwards compatibility: clients omitting `namespace`/`instance` interoperate
      exactly as before (`"default"`/`"default"`).
- [ ] Ambiguity: a second join of the same name with a different instance on one
      connection returns `session.ambiguous_instance`.
- [ ] Authenticator: a server configured with a namespace-assigning authenticator
      overrides the client's declared namespace; a denied request returns
      `namespace.forbidden`.
- [ ] Pool isolation: matchmaking pairs only within a namespace; minted sessions
      are namespaced.
- [ ] Run the matrix against both reference servers.

## Acceptance Criteria

- All scenarios pass against the TS and Go servers with each SDK.
- Cross-namespace leakage is impossible (no session, presence, topic, or data
  visibility across namespaces).
- Legacy (no namespace/instance) behavior is unchanged.
