---
id: "01kyvxzp5"
title: "Refactor Python server for the Project control-plane model"
status: pending
priority: high
type: feature
dependencies: ["01kyvh0we"]
tags: ["server", "python", "protocol", "control-plane", "breaking-change"]
created_at: 2026-07-31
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

- [ ] Rename `namespace` → `project` in handshake/welcome and all scoping keys
      (sessions, pools, topics, data store).
- [ ] Add the **control-plane HTTP REST API** (`/admin/projects` CRUD) with
      management-key Bearer auth, separate from the WebSocket data plane.
- [ ] Add a **Project store** (interface + in-memory default; pluggable) holding
      `id`, `displayName`, `lockdown`, `keys`, `policies`.
- [ ] Resolve implicit (undeclared, permissive) vs declared (provisioned,
      enforced) Project modes on connect.
- [ ] Implement **MatchmakingPolicy** as pre-declared pools; resolve `pool/enter`
      by `policy` name (default fallback), errors `pool.policy_required` /
      `pool.policy_not_found`; reuse the existing pool engine.
- [ ] Enforce **lockdown** (`project.lockdown` on ad-hoc `create: true`).
- [ ] Wire the **credential → Project** binding (`keys`), authoritative over the
      declared project; mismatch → `project.forbidden`. Compose with the auth
      authenticator (`[[01ky0fjt5]]`).
- [ ] Add/rename error codes (`project.forbidden`, `project.not_found`,
      `project.lockdown`, `pool.policy_not_found`, `pool.policy_required`;
      HTTP 401/404/409).
- [ ] Update server tests to the Project + policy model.

## Acceptance Criteria

- Python server scopes everything by Project; handshake/welcome use `project`;
  no residual namespace wire behavior.
- `/admin/projects` control-plane API works with management-key auth and a
  persisted Project store.
- Policy-based matchmaking and lockdown enforced for declared Projects; implicit
  Projects preserve today's permissive behavior.
- Credential→Project binding and new/renamed error codes behave per spec; server
  test suite passes.
