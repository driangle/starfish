---
id: "01kyvy26t"
title: "Refactor Go server for the Project control-plane model"
status: completed
priority: high
type: feature
dependencies: ["01kyvh0we"]
tags: ["server", "golang", "protocol", "control-plane", "breaking-change"]
touches: ["server/golang"]
created_at: 2026-07-31
completed_at: 2026-07-31
---

# Refactor Go server for the Project control-plane model

## Objective

Implement the **Project control-plane model** in the Go server
(`servers/golang/starfish/`), per the updated protocol spec (`[[01kyvh0we]]`).
Mirror the TypeScript reference server refactor (`[[01kyvxzp4]]`): fold
namespace → Project, add the control-plane provisioning API, and make
matchmaking policy-driven.

Builds on the multi-client namespace work (`[[01kyn7a52]]`) and pool matchmaking
(`[[01kxjn8kw]]`). Blocked on the spec task.

## Tasks

- [x] Rename `namespace` → `project` in handshake/welcome and all scoping keys
      (sessions, pools, topics, data store).
- [x] Add the **control-plane HTTP REST API** (`/admin/projects` CRUD) with
      management-key Bearer auth, separate from the WebSocket data plane.
- [x] Add a **Project store** (interface + in-memory default; pluggable) holding
      `id`, `displayName`, `lockdown`, `keys`, `policies`.
- [x] Resolve implicit vs declared Project modes on connect.
- [x] Implement **MatchmakingPolicy** as pre-declared pools; resolve `pool/enter`
      by `policy` name (default fallback), errors `pool.policy_required` /
      `pool.policy_not_found`; reuse the existing pool engine.
- [x] Enforce **lockdown** (`project.lockdown` on ad-hoc `create: true`).
- [x] Wire the **credential → Project** binding (`keys`), authoritative over the
      declared project; mismatch → `project.forbidden`. Compose with the auth
      authenticator (`[[01ky0fjsw]]`).
- [x] Add/rename error codes (`project.forbidden`, `project.not_found`,
      `project.lockdown`, `pool.policy_not_found`, `pool.policy_required`;
      HTTP 401/404/409).
- [x] Update server tests to the Project + policy model.

## Acceptance Criteria

- Go server scopes everything by Project; handshake/welcome use `project`; no
  residual namespace wire behavior.
- `/admin/projects` control-plane API works with management-key auth and a
  persisted Project store.
- Policy-based matchmaking and lockdown enforced for declared Projects; implicit
  Projects preserve today's permissive behavior.
- Credential→Project binding and new/renamed error codes behave per spec; server
  test suite passes.
