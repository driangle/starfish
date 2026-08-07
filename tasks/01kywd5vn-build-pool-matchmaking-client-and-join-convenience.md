---
title: "Build pool matchmaking client and Join convenience in the Go SDK"
id: "01kywd5vn"
status: completed
priority: high
type: feature
phase: mvp
dependencies: ["01kyvy26w"]
tags: ["sdk", "golang", "protocol", "matchmaking"]
touches: ["sdk/golang"]
created_at: "2026-07-31"
completed_at: 2026-07-31
---

# Build pool matchmaking client and Join convenience in the Go SDK

## Objective

The Go SDK (`sdks/golang/`) has **no pool/matchmaking client at all** — pool
matchmaking was added to the Go *server* (`[[01kxjn8kw]]`) and to the TS/Python/
Swift SDKs, but a "pool matchmaking Go SDK" task was never created. The Project
refactor (`[[01kyvy26w]]`) renamed namespace → Project and surfaced the new
error codes, but deliberately deferred the pool work because there was no base
pool client to extend.

This task builds the pool matchmaking client in the Go SDK to parity with the
TypeScript SDK (`sdks/typescript/src/pool.ts`, `pool-enter.ts`, `pool-roster.ts`,
`pool-types.ts`), including the **Project-model** additions: policy-based entry
and the one-call `Join` convenience. The signal bridge (`[[01kyvxzp9]]`) and Go
example projects (`[[01kyvy26y]]`) depend on this.

## Context

Reference implementation: the TypeScript SDK `Pool` class exposes `enter`
(overloaded: ad-hoc `pool` + config, or policy-based), `leave`, `claim`,
`accept`, `reject`, `assign`, a `matched` event stream, and a member roster.
Pool operations no longer require an active session (matchmaking precedes
session membership under the Project model).

The Project error constants (`ErrPoolPolicyNotFound`, `ErrPoolPolicyRequired`,
`ErrProjectLockdown`) already exist in `sdks/golang/starfish/errors.go` from
`[[01kyvy26w]]`; wire them into the pool flow.

## Tasks

- [x] Add a pool client (`starfish/pool.go` + supporting files) with `EnterPool`
      supporting both the **ad-hoc/legacy** form (client supplies pool name +
      `mode`/`groupSize`/`filter`/`create`) and the **policy** form (named
      policy, or default policy when omitted). Mirror the wire payloads in
      `sdks/typescript/src/pool-enter.ts`. _(Go has no overloading: the ad-hoc
      form is `Pool.Enter`, the policy form is `Pool.EnterPolicy`.)_
- [x] Emit a `pool/matched` event and maintain a member roster for claim-based
      modes (mirror `pool-roster.ts`). _(Callback registration `OnMatched`/
      `OnMembersChange`/… returning `Unsubscribe`, matching the Go SDK idiom.)_
- [x] Add the interactive modes: `Claim`/`Accept`/`Reject` (claim/mutual/
      propose) and `Assign` (delegated), reaching parity with the TS `Pool`.
- [x] Add a `Join(ctx, project, opts)`-style convenience that connects
      (declaring the Project), enters the named-or-default policy, waits for the
      match, and auto-joins the minted session — the "join a Project, not a
      Session" ergonomic (§7.12). Policy-less join uses the Project's default
      policy. _(Named `Client.JoinProject`; `Client.Join` is the session join.)_
- [x] Handle the pool/Project error codes in the flow (`pool.policy_not_found`,
      `pool.policy_required`, `project.lockdown`). _(Surface unchanged from
      `sendAndWait` as `*starfish.StarfishError`; verified E2E for
      `pool.policy_not_found` against the TS server.)_
- [x] Unit tests for the pool client + `Join`; integration tests against the Go
      and TS servers (mirror `[[01kxjn8r5]]`). _(Ad-hoc auto-match verified vs.
      the Go server; policy `EnterPolicy` + `JoinProject` + policy error verified
      vs. the TS server with a declared default-policy Project.)_
- [x] Update the Go SDK README with a pool/matchmaking + `Join` section.

## Acceptance Criteria

- The Go SDK has a pool client with both the ad-hoc (legacy) and policy-based
  `EnterPool` forms; the legacy path works in implicit/non-lockdown Projects.
- `Join(project, { policy })` connects + matches + joins a session in one call;
  a policy-less join uses the Project's default policy.
- Interactive modes (claim/mutual/propose/delegated) reach parity with the TS
  SDK's `Pool`.
- Pool/Project error codes surface as `*starfish.StarfishError` with the
  exported code constants.
- Unit and integration tests pass.
