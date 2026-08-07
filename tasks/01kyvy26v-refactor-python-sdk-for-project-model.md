---
id: "01kyvy26v"
title: "Refactor Python SDK for the Project model"
status: completed
priority: high
type: feature
dependencies: ["01kyvh0we"]
tags: ["sdk", "python", "protocol", "breaking-change"]
touches: ["sdk/python"]
created_at: 2026-07-31
completed_at: 2026-07-31
---

# Refactor Python SDK for the Project model

## Objective

Update the Python SDK (`sdks/python/`) to the **Project model**, per the updated
protocol spec (`[[01kyvh0we]]`), mirroring the TypeScript SDK refactor
(`[[01kyvxzp6]]`): namespace → Project, policy-based matchmaking, one-call
"join the project."

Builds on the multi-client namespace work (`[[01kyn7ah2]]`) and pool matchmaking
(`[[01kxjn8nt]]`). Blocked on the spec task.

## Tasks

- [x] Rename the connect option `namespace` → `project`; parse the `project` echo
      from the welcome.
- [x] Add a `policy` field to the pool-enter API; keep the legacy client-config
      form for implicit / non-lockdown Projects.
- [x] Add a **`join(project, policy=None, attributes=None)`** convenience that
      connects, enters the named-or-default policy, and auto-joins the matched
      session.
- [x] Surface new/renamed errors: `project.forbidden`, `project.not_found`,
      `project.lockdown`, `pool.policy_not_found`, `pool.policy_required`.
- [x] Do **not** add the control-plane admin API to the client SDK; document the
      boundary.
- [x] Update unit tests for the Project + policy API.

## Acceptance Criteria

- SDK declares a `project` at connect and reads it back from the welcome.
- `join(project, policy=…)` connects + matches + joins in one call; policy-less
  join uses the default policy.
- New/renamed errors surface; legacy client-config pool path still works for
  implicit/non-lockdown Projects.
- Existing SDK tests pass; no residual `namespace` public surface.
