---
title: "Multi-client: Go server namespace + session instance"
id: "01kyn7a52"
status: completed
priority: high
effort: medium
type: feature
phase: mvp
parent: "01kwyst5m"
tags: ["multi-client", "namespace", "server", "golang"]
touches: ["server/golang"]
created_at: "2026-07-28"
completed_at: 2026-07-28
---

# Multi-client: Go server namespace + session instance

## Objective

Implement namespace isolation and per-instantiation session identity in the Go
reference server, mirroring the TypeScript server (task `01kyn79z9`), per
protocol spec §3.5 and §6.1. Sessions resolve within the connection namespace
and are keyed by the `(namespace, name, instance)` triple.

## Context

Today sessions live in one flat `sessions map[string]*Session` keyed by name
(`servers/golang/starfish/server.go:47`), and `handleSessionJoin` merges any two
clients sharing `Header.Session` (`handler_session.go:10`). The spec revision is
in `protocol/spec/starfish-v0.1.md` (§3.5, §6.1, §3.4.6, §20.2).

Isolation is **decoupled from auth**. Add a pluggable `Authenticator` seam
(default allow-all → declared-or-`"default"` namespace) so users can bring their
own scheme without the protocol prescribing one.

## Tasks

- [x] Define an `Authenticator` interface (hello `auth` envelope + declared
      namespace → result or reject); ship an allow-all default (`auth.go`, wired
      via `Config.Authenticator`).
- [x] Resolve the effective namespace at hello in `handler_connection.go`; store
      it on the client; echo `namespace` in the welcome.
- [x] Return `namespace.forbidden` when the authenticator denies the requested
      namespace.
- [x] Change the session map key to the `(namespace, name, instance)` triple;
      add `SessionKey()` (`keys.go`); update `GetSession` / `GetOrCreateSession`
      / `RemoveSession` + new `GetSessionFor(c, name)` read path.
- [x] In `handler_session.go`, build the key from connection namespace +
      `Header.Session` + `payload.Instance` (default `"default"`).
- [x] Return `session.ambiguous_instance` on a second join of the same name with
      a different instance on one connection.
- [x] Store `namespace` / `name` / `instance` on `Session` (`session.go`); pools
      carry `namespace` (`pool.go`) for object-based cleanup.
- [x] Scope the pool registry by namespace; pool-matched sessions land in the
      client's namespace with the `"default"` instance (joined via normal
      `session/join`, so no extra code needed).
- [x] Enforce namespace on every session/pool/topic/data lookup (spec §25 rule
      10); namespace fixed at handshake, never derived per-message.
- [x] Restore the namespace binding on resume (`resume.go`, `resume_pool.go`).
- [x] Unit tests: isolation, instancing, ambiguous-instance, authenticator hook,
      pool isolation (`multi_client_test.go`, 12 tests).

## Acceptance Criteria

- Behavior matches the TypeScript server (task `01kyn79z9`) acceptance criteria.
- Distinct namespaces / distinct instances yield distinct sessions; identical
  triples merge.
- Omitting `namespace`/`instance` reproduces the prior flat-keyspace behavior.
- Pluggable `Authenticator` can assign/constrain the namespace; default allow-all.
- Pool matchmaking pairs only within a namespace; minted sessions are namespaced.
