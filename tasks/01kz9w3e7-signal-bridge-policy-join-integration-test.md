---
title: "Signal bridge: policy-join integration test"
id: "01kz9w3e7"
phase: mvp
status: completed
priority: medium
type: feature
dependencies: ["01kyvxzp9"]
tags: ["bridge", "golang", "testing", "integration"]
touches: ["bridge", "sdk/golang", "server/golang", "tooling", "docs"]
created_at: "2026-08-05"
completed_at: 2026-08-07
---

# Signal bridge: policy-join integration test

## Objective

Add an end-to-end integration test that exercises the signal bridge's
**policy-based** session landing (`--policy`), against a real Starfish server.

The bridge's Project-model refactor (`[[01kyvxzp9]]`) added two ways to land in a
session: a fixed `--session` (covered end-to-end by the existing
`integration/midi` and `integration/osc` suites) and a `--policy` matchmaking
join. The policy path is currently covered only by **unit** tests (flag
validation + config mapping) — `bridge.Connect`'s `land()` policy branch, which
calls the Go SDK's `JoinProject` (enter policy → await match → join minted
session), has no real-server coverage.

A policy join differs fundamentally from a fixed-session join and needs more
harness support:

- It **awaits a match**, so it lands only when the server can form a group. With
  a policy `groupSize` of 2, the bridge alone hangs — the test needs a **second
  participant** entering the same pool (via the SDK's `JoinProject` /
  `Pool().EnterPolicy`), not a peer joining a fixed session as
  `bridgetest.NewSDKClient` does today.
- The policy must be **declared on a Project** through the control-plane admin
  API (`POST /admin/projects`, §26), which is guarded by a **management key**.
  The bridge integration script starts the Go server with no `-mgmt-key`, so the
  admin API is disabled and no Project/policy can be provisioned.

## Prerequisite check

- [x] Confirm the Go server's `auto`-mode matchmaking with `groupSize: 2` is
      complete enough to match two policy entrants into one minted session
      (see `servers/golang/starfish/handler_pool_enter.go` / `server_pool.go`
      and the Go SDK's `join_project_test.go`). If it is not, this task is
      blocked on that server work — record the gap and stop.

## Tasks

- [x] Teach the bridge integration runner to launch a **control-plane-enabled**
      server: pass `-mgmt-key` (or `STARFISH_MGMT_KEY`) in
      `scripts/run-bridge-integration-tests.sh` (and any per-server starter that
      needs it), and surface the key + admin base URL to the test process.
- [x] Add an **admin-provisioning helper** to `integration/bridgetest` that
      `POST`s a Project with a matchmaking policy (e.g.
      `{name: "pair", mode: "auto", groupSize: 2, default: true}`) to
      `/admin/projects` using the management key, and cleans it up.
- [x] Extend the harness so a peer can **enter the same policy pool** (not just
      join a fixed session), so the server can match the bridge and the peer.
- [x] Add `integration/bridge/` (or reuse an existing connector suite) with a
      test that provisions the Project, runs the bridge with
      `--project <p> --policy pair`, enters a peer into the same pool, and
      asserts both land in the minted session and a topic message flows
      (mirroring the fixed-session `midi`/`osc` assertions).
- [x] Wire the new suite into the Makefile (`test-bridge*`) so
      `make test-bridge` runs it, and document it in the bridge `CLAUDE.md`
      Testing section.

## Acceptance Criteria

- An integration test drives the bridge's `--policy` path against a real server
  and passes: the bridge and a peer are matched into one server-minted session
  and exchange a topic message.
- The test provisions its Project + policy through the control-plane admin API
  and tears it down; it skips cleanly (like the other bridge suites) when no
  server / management key is available.
- `make test-bridge` runs the new suite; the bridge's existing suites and unit
  tests still pass.
