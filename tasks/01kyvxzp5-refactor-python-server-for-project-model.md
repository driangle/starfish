---
id: "01kyvxzp5"
title: "Refactor Python server for the Project control-plane model"
status: completed
priority: high
type: feature
dependencies: ["01kyvh0we"]
tags: ["server", "python", "protocol", "control-plane", "breaking-change"]
touches: ["server/python"]
created_at: 2026-07-31
completed_at: 2026-07-31
---

# Refactor Python server for the Project control-plane model

## Objective

Implement the **Project control-plane model** in the Python server
(`servers/python/`), per the updated protocol spec (`[[01kyvh0we]]`). Mirror the
TypeScript reference server refactor (`[[01kyvxzp4]]`): fold namespace → Project,
add the control-plane provisioning API, and make matchmaking policy-driven.

Builds on the multi-client namespace work (`[[01kyn7a52]]` server family) and
pool matchmaking (`[[01kxjn8kw]]`). Blocked on the spec task.

## Tasks

- [x] Rename `namespace` → `project` in handshake/welcome and all scoping keys
      (sessions, pools, topics, data store).
- [x] Add the **control-plane HTTP REST API** (`/admin/projects` CRUD) with
      management-key Bearer auth, separate from the WebSocket data plane.
- [x] Add a **Project store** (interface + in-memory default; pluggable) holding
      `id`, `displayName`, `lockdown`, `keys`, `policies`.
- [x] Resolve implicit (undeclared, permissive) vs declared (provisioned,
      enforced) Project modes on connect.
- [x] Implement **MatchmakingPolicy** as pre-declared pools; resolve `pool/enter`
      by `policy` name (default fallback), errors `pool.policy_required` /
      `pool.policy_not_found`; reuse the existing pool engine.
- [x] Enforce **lockdown** (`project.lockdown` on ad-hoc `create: true`).
- [x] Wire the **credential → Project** binding (`keys`), authoritative over the
      declared project; mismatch → `project.forbidden`. Compose with the auth
      authenticator (`[[01ky0fjt5]]`).
- [x] Add/rename error codes (`project.forbidden`, `project.not_found`,
      `project.lockdown`, `pool.policy_not_found`, `pool.policy_required`;
      HTTP 401/404/409).
- [x] Update server tests to the Project + policy model.

## Acceptance Criteria

- Python server scopes everything by Project; handshake/welcome use `project`;
  no residual namespace wire behavior.
- `/admin/projects` control-plane API works with management-key auth and a
  persisted Project store.
- Policy-based matchmaking and lockdown enforced for declared Projects; implicit
  Projects preserve today's permissive behavior.
- Credential→Project binding and new/renamed error codes behave per spec; server
  test suite passes.

## Implementation Notes

Two deliberate deviations from the TypeScript reference (`[[01kyvxzp4]]`), both
driven by the Python baseline / runtime rather than the spec:

- **No `instance` dimension.** The Python server predates the multi-client
  session-instance work; its sessions are keyed by name only. Scoping keys are
  `(project, name)` for sessions and pools — Project isolation per §3.5.4 — but
  the per-instantiation `instance` split (`[[01kyn7a52]]`, §6.1) is left to that
  separate work. `client.sessions` stays a `set[str]`.
- **Control plane on its own port.** The data plane rides the `websockets`
  server, whose handshake hook cannot read HTTP request bodies. The control
  plane (spec §26, explicitly a *separate, out-of-band service*) therefore runs
  as a small dedicated asyncio HTTP listener (`admin_server.py`) on
  `management_port`, started only when `management_key` is set. The routing core
  (`admin_api.handle_admin_request`) is transport-agnostic and unit-tested
  directly, with an end-to-end HTTP test over the real socket.

New modules: `keys.py`, `auth.py`, `project_store.py`, `admin_api.py`,
`admin_server.py`. New tests: `test_project_store.py`, `test_admin_api.py`,
`test_admin_server.py`, `test_project_policy.py`, `test_integration_project.py`
(111 tests pass; `ruff` clean).
