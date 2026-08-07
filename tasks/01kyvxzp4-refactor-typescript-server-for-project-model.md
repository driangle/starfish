---
id: "01kyvxzp4"
title: "Refactor TypeScript server for the Project control-plane model"
status: completed
priority: high
type: feature
dependencies: ["01kyvh0we"]
tags: ["server", "typescript", "protocol", "control-plane", "breaking-change"]
touches: ["server/typescript"]
created_at: 2026-07-31
completed_at: 2026-07-31
---

# Refactor TypeScript server for the Project control-plane model

## Objective

Implement the **Project control-plane model** in the TypeScript reference
server (`servers/typescript/`), per the updated protocol spec (see
`[[01kyvh0we]]` for the authoritative design). This folds the former
**namespace** into **Project**, adds the **control-plane provisioning API**, and
turns matchmaking into declared **policies** so clients no longer supply pool
config.

This builds directly on the multi-client namespace work (`[[01kyn79z9]]`) and
the pool matchmaking work (`[[01kxjn8m7]]`). Blocked on the spec task.

## Tasks

- [x] Rename `namespace` → `project` in the handshake/welcome handling and in
      session/pool/topic/data-store scoping keys (evolve the `01kyn79z9` code).
- [x] Add a **control-plane HTTP REST API** (`/admin/projects` CRUD) separate
      from the `wss://…/starfish` data plane: create/read/update/delete/list
      Projects, guarded by a management (admin) key via `Authorization: Bearer`.
- [x] Add a **Project store** abstraction (interface + in-memory default;
      pluggable for durable backends) holding Project config
      (`id`, `displayName`, `lockdown`, `keys`, `policies`).
- [x] Resolve Project **operating mode** on connect: undeclared id → implicit
      (permissive, today's behavior); provisioned id → declared (enforced).
- [x] Implement **MatchmakingPolicy** as pre-declared pools; resolve `pool/enter`
      by `policy` name (default-policy fallback), rejecting with
      `pool.policy_required` / `pool.policy_not_found`. Reuse the existing pool
      engine for the actual matching.
- [x] Enforce **lockdown**: reject ad-hoc `create: true` on `session/join` and
      `pool/enter` with `project.lockdown` when the Project sets `lockdown: true`.
- [x] Wire the **credential → Project** binding point (Project `keys`): when a
      credential maps to a Project, it is authoritative and overrides the
      client-declared `project`; mismatch → `project.forbidden`. Compose with the
      auth authenticator (`[[01ky0fjt2]]`).
- [x] Add/rename error codes: `project.forbidden` (was `namespace.forbidden`),
      `project.not_found`, `project.lockdown`, `pool.policy_not_found`,
      `pool.policy_required`; control-plane HTTP 401/404/409.
- [x] Update server unit/integration tests to the Project + policy model.

## Acceptance Criteria

- The server scopes all sessions/pools/topics/data by **Project**; no residual
  "namespace" wire behavior; handshake/welcome use `project`.
- The `/admin/projects` control-plane API works (CRUD + management-key auth), and
  Project config is persisted via the store abstraction.
- Declared Projects enforce policy-based matchmaking (`pool/enter` by policy
  name, default resolution) and `lockdown`; implicit Projects preserve today's
  permissive behavior.
- Credential→Project binding overrides the declared project and errors correctly.
- New/renamed error codes are emitted per spec; server test suite passes.
