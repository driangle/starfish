---
id: "01kyvxzp6"
title: "Refactor TypeScript SDK for the Project model"
status: completed
priority: high
type: feature
dependencies: ["01kyvh0we"]
tags: ["sdk", "typescript", "protocol", "breaking-change"]
touches: ["sdk/typescript"]
created_at: 2026-07-31
completed_at: 2026-07-31
---

# Refactor TypeScript SDK for the Project model

## Objective

Update the TypeScript SDK (`sdks/typescript/`) to the **Project model**, per the
updated protocol spec (`[[01kyvh0we]]`). This renames namespace → Project on the
client, adds **policy-based matchmaking** so the client no longer supplies pool
config, and exposes a one-call **"join the project"** ergonomic.

Builds on the multi-client namespace work (`[[01kyn7aab]]`) and pool matchmaking
(`[[01kxjn8mq]]`). This is the reference SDK — adapters and examples depend on
it. Blocked on the spec task.

## Tasks

- [x] Rename the connect option `namespace` → `project` and parse the `project`
      echo from the welcome (evolve the `01kyn7aab` code).
- [x] Add a `policy` field to the pool-enter API in lieu of client-supplied
      `mode`/`groupSize`/`filter`; keep the legacy client-config form working
      against implicit / non-lockdown Projects.
- [x] Add **`starfish.join(project, { policy?, attributes? })`** sugar that
      connects (declaring the Project), enters the named-or-default policy, and
      auto-joins the matched session — realizing "join a Project, not a Session."
- [x] Surface the new/renamed errors in `StarfishError`: `project.forbidden`,
      `project.not_found`, `project.lockdown`, `pool.policy_not_found`,
      `pool.policy_required`.
- [x] (Optional, note only) do **not** add the control-plane admin API to the
      client SDK; provisioning is server/dashboard side. Document this boundary.
- [x] Update unit tests and type definitions for the Project + policy API.

## Acceptance Criteria

- The SDK declares a `project` (not `namespace`) at connect and reads it back
  from the welcome.
- `join(project, { policy })` connects + matches + joins a session in one call;
  policy-less join uses the Project's default policy.
- New/renamed errors are parsed and typed; the legacy client-config pool path
  still works for implicit/non-lockdown Projects.
- Existing SDK tests pass with the updated API; no residual `namespace` public
  surface.
