---
id: "01kyvy2df"
phase: mvp
title: "Refactor JVM SDK for the Project model"
status: completed
priority: medium
type: feature
dependencies: ["01kyvh0we"]
tags: ["sdk", "jvm", "protocol", "breaking-change"]
touches: ["sdk/jvm"]
created_at: 2026-07-31
completed_at: 2026-08-07
---

# Refactor JVM SDK for the Project model

## Objective

Update the JVM SDK (`sdks/jvm/`) to the **Project model**, per the updated
protocol spec (`[[01kyvh0we]]`), mirroring the TypeScript SDK refactor
(`[[01kyvxzp6]]`): namespace → Project, policy-based matchmaking, one-call
"join the project."

Builds on the JVM SDK implementation (`[[01kxbrhex]]`). Blocked on the spec task.
Note: JVM SDK pool matchmaking may not be implemented yet — if not, add
policy-based entry as part of this refactor rather than the legacy client-config
form.

## Tasks

- [x] Rename the connect option `namespace` → `project`; parse the `project` echo
      from the welcome.
- [x] Add a `policy` field to the pool-enter API (and the underlying pool support
      if not yet present); keep any legacy client-config form working for
      implicit / non-lockdown Projects.
- [x] Add a **`joinProject(project, options)`** convenience that connects,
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
- New/renamed errors surface; no residual `namespace` public surface.
- SDK tests pass.
