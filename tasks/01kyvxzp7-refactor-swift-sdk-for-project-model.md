---
id: "01kyvxzp7"
phase: mvp
title: "Refactor Swift SDK for the Project model"
status: completed
priority: high
type: feature
dependencies: ["01kyvh0we"]
tags: ["sdk", "swift", "protocol", "breaking-change"]
touches: ["sdk/swift"]
created_at: 2026-07-31
completed_at: 2026-08-01
---

# Refactor Swift SDK for the Project model

## Objective

Update the Swift SDK (`sdks/swift/`) to the **Project model**, per the updated
protocol spec (`[[01kyvh0we]]`), mirroring the TypeScript SDK refactor
(`[[01kyvxzp6]]`): namespace → Project, policy-based matchmaking, one-call
"join the project."

Builds on the multi-client namespace work (`[[01kyn7ars]]`) and pool matchmaking
(`[[01kxjn8p4]]`). Blocked on the spec task.

## Tasks

- [x] Rename the connect option `namespace` → `project`; parse the `project` echo
      from the welcome.
- [x] Add a `policy` field to the pool-enter API; keep the legacy client-config
      form for implicit / non-lockdown Projects.
- [x] Add a **`join(project:policy:attributes:)`** convenience that connects,
      enters the named-or-default policy, and auto-joins the matched session.
- [x] Surface new/renamed errors: `project.forbidden`, `project.not_found`,
      `project.lockdown`, `pool.policy_not_found`, `pool.policy_required`.
- [x] Do **not** add the control-plane admin API to the client SDK; document the
      boundary.
- [x] Update unit tests for the Project + policy API.

## Acceptance Criteria

- SDK declares a `project` at connect and reads it back from the welcome.
- The join convenience connects + matches + joins in one call; policy-less join
  uses the default policy.
- New/renamed errors surface; legacy client-config pool path still works for
  implicit/non-lockdown Projects.
- Existing SDK tests pass; no residual `namespace` public surface.
