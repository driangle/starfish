---
id: "01kyvy26y"
phase: mvp
title: "Update example projects for the Project model"
status: completed
priority: medium
type: feature
dependencies: ["01kyvxzp6", "01kyvy26v", "01kyvy26w", "01kyvxzp8", "01kyvy26x"]
tags: ["examples", "protocol", "breaking-change"]
touches: ["sdk/typescript", "sdk/python", "sdk/golang", "adapters"]
created_at: 2026-07-31
completed_at: 2026-08-06
---

# Update example projects for the Project model

## Objective

Update the example projects to the **Project model**, per the updated protocol
spec (`[[01kyvh0we]]`) and the refactored SDKs/adapters. Examples should declare
a **Project** and use **policy-based join** instead of client-side pool
matchmaking. Mirrors the earlier envelope-refactor examples update
(`[[01kxrcs1e]]`).

Blocked on the SDK and adapter refactors (`[[01kyvxzp6]]`, `[[01kyvy26v]]`,
`[[01kyvy26w]]`, `[[01kyvxzp8]]`, `[[01kyvy26x]]`).

## Tasks

- [x] Update the TypeScript, Python, and Go SDK example projects to declare a
      `project` and use `join(project, { policy })`.
- [x] Update the p5.js and Three.js adapter example projects likewise.
- [x] Refactor the pool-matchmaking examples (`[[01kxjn8rv]]`, `[[01kxjn8st]]`,
      `[[01kxjn8t7]]`, `[[01kxjn8tq]]`) to the declared-policy model — the example
      should provision a Project with a policy (or document the provisioning step)
      and have clients join by policy rather than creating pools client-side.
- [x] Update example READMEs to explain the Project + provisioning + policy flow.

## Implementation notes

- Feature examples (connection, pub/sub, presence, shared state, clock sync)
  declare the **implicit** Project `starfish-examples` and keep zero-config
  named-session joins. Only the pool-matchmaking examples use the
  provision-a-Project → join-by-policy flow against a **declared** Project
  `starfish-matchmaking` (default `auto` policy `duos`, group size 2).
- Added `scripts/provision-example-project.sh` (control-plane `POST /admin/projects`)
  and documented it in the example READMEs + top-level `examples/README.md`.
- Added a Go pool-matchmaking example (`examples/golang/poolmatchmaking/`), which
  the Go SDK previously lacked, to demonstrate `JoinProject(project, { policy })`.
- **SDK fix discovered while verifying end-to-end:** TS `join-project.ts` and
  Python `join_project.py` joined the matched session *without* `create: true`,
  so the documented `joinProject`/`join_project` flow failed against a live
  server ("Session does not exist") — the matched session is minted lazily and
  created on first join. Both now pass `create: true`, matching the Go SDK. This
  also unblocks the p5.js/Three.js adapters, which call `joinProject` internally
  (adapter globals rebuilt).
- Verified end-to-end against a running server (Go + TypeScript): feature
  examples run zero-config; TS/Python/Go pool-matchmaking examples each match two
  clients into one session and exchange a message. All SDK/adapter check suites
  pass (TS 393, Python 292, p5.js 59, Three.js 69).

## Acceptance Criteria

- All example projects declare a `project` and match via a declared policy; no
  client-side pool creation in the primary examples.
- Pool-matchmaking examples demonstrate the provision-a-Project-then-join-by-policy
  flow.
- Examples run against a refactored server; READMEs updated; no stray
  `namespace` usage.
