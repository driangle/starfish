---
id: "01kyvy26w"
title: "Refactor Go SDK for the Project model"
status: completed
priority: high
type: feature
dependencies: ["01kyvh0we"]
tags: ["sdk", "golang", "protocol", "breaking-change"]
touches: ["sdk/golang"]
created_at: 2026-07-31
completed_at: 2026-07-31
---

# Refactor Go SDK for the Project model

## Objective

Update the Go SDK (`sdks/golang/`) to the **Project model**, per the updated
protocol spec (`[[01kyvh0we]]`), mirroring the TypeScript SDK refactor
(`[[01kyvxzp6]]`): namespace → Project, policy-based matchmaking, one-call
"join the project." The signal bridge depends on this SDK (`[[01kyvxzp9]]`).

Builds on the multi-client namespace work (`[[01kyn7adr]]`). Blocked on the spec
task.

## Scope note

During execution we found the Go SDK has **no pool/matchmaking client at all**
(it was never built — pool matchmaking landed in the Go *server* and the other
SDKs, but a "pool matchmaking Go SDK" task was never created). The pool-enter,
policy, and `Join` items all presuppose that missing base. Per decision, this
task was scoped to **rename + error surfacing + docs**; the entire pool client
and the `Join` convenience were split into a dedicated follow-up task
(`[[01kywd5vn]]`).

## Tasks

- [x] Rename the connect option `namespace` → `project`; parse the `project` echo
      from the welcome.
- [~] Add a `policy` field to the pool-enter API; keep the legacy client-config
      form — **deferred to `[[01kywd5vn]]`** (no pool client exists in Go yet).
- [~] Add a **`Join(project, opts)`**-style convenience — **deferred to
      `[[01kywd5vn]]`** (depends on the pool client).
- [x] Surface new/renamed errors: `project.forbidden`, `project.not_found`,
      `project.lockdown`, `pool.policy_not_found`, `pool.policy_required`
      (exported as constants in `errors.go`).
- [x] Do **not** add the control-plane admin API to the client SDK; document the
      boundary (README "Control plane" section).
- [x] Update unit tests for the Project API.

## Acceptance Criteria

- [x] SDK declares a `project` at connect and reads it back from the welcome.
- [~] The join convenience connects + matches + joins in one call — deferred to
      `[[01kywd5vn]]`.
- [x] New/renamed errors surface as exported constants. (Legacy client-config
      pool path is part of the deferred pool client, `[[01kywd5vn]]`.)
- [x] Existing SDK tests pass; no residual `namespace` public surface.
