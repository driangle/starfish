---
id: "01kyvy26w"
title: "Refactor Go SDK for the Project model"
status: pending
priority: high
type: feature
dependencies: ["01kyvh0we"]
tags: ["sdk", "golang", "protocol", "breaking-change"]
created_at: 2026-07-31
---

# Refactor Go SDK for the Project model

## Objective

Update the Go SDK (`sdks/golang/`) to the **Project model**, per the updated
protocol spec (`[[01kyvh0we]]`), mirroring the TypeScript SDK refactor
(`[[01kyvxzp6]]`): namespace → Project, policy-based matchmaking, one-call
"join the project." The signal bridge depends on this SDK (`[[01kyvxzp9]]`).

Builds on the multi-client namespace work (`[[01kyn7adr]]`). Blocked on the spec
task.

## Tasks

- [ ] Rename the connect option `namespace` → `project`; parse the `project` echo
      from the welcome.
- [ ] Add a `policy` field to the pool-enter API; keep the legacy client-config
      form for implicit / non-lockdown Projects.
- [ ] Add a **`Join(project, opts)`**-style convenience that connects, enters the
      named-or-default policy, and auto-joins the matched session.
- [ ] Surface new/renamed errors: `project.forbidden`, `project.not_found`,
      `project.lockdown`, `pool.policy_not_found`, `pool.policy_required`.
- [ ] Do **not** add the control-plane admin API to the client SDK; document the
      boundary.
- [ ] Update unit tests for the Project + policy API.

## Acceptance Criteria

- SDK declares a `project` at connect and reads it back from the welcome.
- The join convenience connects + matches + joins in one call; policy-less join
  uses the default policy.
- New/renamed errors surface; legacy client-config pool path still works for
  implicit/non-lockdown Projects.
- Existing SDK tests pass; no residual `namespace` public surface.
