---
title: "Multi-client: namespace isolation + instance conformance tests"
id: "01kyn7awx"
status: completed
priority: high
effort: medium
type: feature
phase: mvp
dependencies: ["01kyn79z9", "01kyn7a52", "01kyn7aab", "01kyn7adr", "01kyn7ah2", "01kyn7ars"]
tags: ["multi-client", "namespace", "testing", "integration"]
touches: ["sdk/typescript", "sdk/golang", "sdk/python", "sdk/swift", "server/typescript", "server/golang"]
created_at: "2026-07-28"
completed_at: 2026-07-29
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

- [x] Isolation: two clients in different namespaces joining the same session
      name do NOT see each other (distinct sessions, presence, data stores).
- [x] Instancing: two clients with the same name but different `instance` do NOT
      merge; same `(namespace, name, instance)` triple DOES merge.
- [x] Backwards compatibility: clients omitting `namespace`/`instance` interoperate
      exactly as before (`"default"`/`"default"`).
- [x] Ambiguity: a second join of the same name with a different instance on one
      connection returns `session.ambiguous_instance`.
- [x] Authenticator: a server configured with a namespace-assigning authenticator
      overrides the client's declared namespace; a denied request returns
      `namespace.forbidden`.
      _Covered by server unit tests for both servers
      (`servers/typescript/src/multi_client.test.ts` "pluggable authenticator",
      `servers/golang/.../multi_client_test.go` `TestAuthenticator*`): the SDK
      integration harness starts a shared allow-all server that never rejects, so
      this scenario is verified where the authenticator is configured._
- [x] Pool isolation: matchmaking pairs only within a namespace; minted sessions
      are namespaced.
      _SDK end-to-end in TS/Python/Swift; the Go SDK has no pool client API, so
      Go pool isolation is covered by `TestPoolIsolationAcrossNamespaces` in the
      Go server unit tests._
- [x] Run the matrix against both reference servers.
      _New per-SDK `multi_client` suites run under the existing
      `test-sdk-<sdk>-<server>` targets, exercised against both the TS and Go
      servers. Python server is out of scope (no namespace support)._

## Acceptance Criteria

- All scenarios pass against the TS and Go servers with each SDK.
- Cross-namespace leakage is impossible (no session, presence, topic, or data
  visibility across namespaces).
- Legacy (no namespace/instance) behavior is unchanged.

## Implementation Notes

New conformance suites (one per SDK, run against both servers by the existing
`test-sdk-*` targets):

- `sdks/typescript/integration/multi_client.test.ts`
- `sdks/golang/integration/multi_client_test.go`
- `sdks/python/integration/test_multi_client.py`
- `sdks/swift/integration/MultiClientIntegrationTests.swift`

Each SDK's integration client factory gained a namespace parameter
(`create_client`/`newClientNS`/`makeClient`/existing TS `createClient`), plus a
`uniqueNamespace` helper.

The conformance tests surfaced two genuine SDK defects, both fixed:

1. **Go SDK — peer join/leave events dropped.** The session manager was
   registered on `Resource: "client"` and its handler guarded on the same, but
   both servers emit `session/connected` and `session/disconnected`. An
   already-joined client never observed peers arriving/leaving, so the "merge"
   scenario failed. Fixed the event routing to `Resource: "session"`
   (`sdks/golang/starfish/client.go`, `session.go`) and corrected the unit test
   that had codified the wrong resource (`session_test.go`).

2. **Swift SDK — server error responses never surfaced.** `PendingRequests`
   detected errors via `header.resource == "error"`, but server error frames use
   the originating resource (e.g. `session`) with `payload.status == "error"` and
   a nested `error` object. Requests that failed server-side resolved as success,
   so `session.ambiguous_instance` was swallowed. Fixed detection to key off
   `payload.status`/`payload.error` (`sdks/swift/.../PendingRequests.swift`) and
   corrected the unit test that used the fake error shape
   (`PendingRequestsTests.swift`). The protocol code is exposed via the thrown
   `StarfishError.details["code"]`.
