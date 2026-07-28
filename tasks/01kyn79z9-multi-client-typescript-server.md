---
title: "Multi-client: TypeScript server namespace + session instance"
id: "01kyn79z9"
status: pending
priority: high
effort: medium
type: feature
phase: multi-client
parent: "01kwyst4k"
tags: ["multi-client", "namespace", "server", "typescript"]
created_at: "2026-07-28"
---

# Multi-client: TypeScript server namespace + session instance

## Objective

Implement namespace isolation and per-instantiation session identity in the
TypeScript reference server, per protocol spec §3.5 (Namespaces) and §6.1
(Session Identity). Sessions must resolve within the connection's namespace and
be keyed by the `(namespace, name, instance)` triple, replacing today's flat
global `Map<string, Session>`.

## Context

Today every session lives in one flat map keyed by the bare session name, so any
two clients passing the same `header.session` merge (`servers/typescript/src/starfish_server.ts:19`,
`handler_session.ts:34`). Isolation and instantiation are the two missing
concepts; the spec revision landed in `protocol/spec/starfish-v0.1.md` (§3.5,
§6.1, §3.4.6, error codes §20.2).

Isolation is **decoupled from auth**: the namespace is a structural scope, and
authentication is a separate, pluggable concern. Introduce a small
**Authenticator** seam so users can supply their own scheme; the default
authenticator is **allow-all**, resolving the effective namespace to the
client's declared value (or `"default"`), preserving current behavior.

## Tasks

- [ ] Add a pluggable `Authenticator` interface: given the hello `auth` envelope
      + declared `namespace`, return `{ authenticated, namespace }` or reject.
      Ship an allow-all default (namespace = declared-or-`"default"`).
- [ ] Resolve the effective namespace at hello in `handler_connection.ts`; store
      it on the connection/client; echo it as `namespace` in the welcome.
- [ ] Reject a client requesting a namespace the authenticator does not grant
      with `namespace.forbidden`.
- [ ] Change the session registry key from `string` to the
      `(namespace, name, instance)` triple (`starfish_server.ts:19`); add a
      `sessionKey()` helper. Update `getSession` / `getOrCreateSession` /
      `removeSession`.
- [ ] In `handler_session.ts`, build the key from connection namespace +
      `header.session` + `payload.instance` (default `"default"`).
- [ ] Reject a second join of the same name with a different instance on one
      connection with `session.ambiguous_instance`.
- [ ] Store `namespace` / `name` / `instance` on the `Session` (`session.ts`).
- [ ] Scope the pool registry by namespace; mint pool-matched sessions under the
      client's namespace with the `"default"` instance (`handler_pool_match.ts`).
- [ ] Ensure all session/pool/topic/data lookups resolve within the connection
      namespace (spec §25 rule 10); never derive namespace from a per-message field.
- [ ] Restore the namespace binding on resume (`resume.ts`).
- [ ] Unit tests: isolation, instancing, ambiguous-instance, authenticator hook.

## Acceptance Criteria

- Two connections in different namespaces joining the same session name land in
  distinct sessions.
- Same name + different `instance` produces distinct sessions; same triple merges.
- Welcome echoes the effective namespace; omitting `namespace`/`instance` behaves
  exactly as the prior single-global-keyspace server (`"default"`/`"default"`).
- A custom `Authenticator` can assign/constrain the namespace; the default is
  allow-all.
- `session.ambiguous_instance` and `namespace.forbidden` are returned per spec.
- Pool matchmaking pairs only within a namespace; minted sessions are namespaced.
