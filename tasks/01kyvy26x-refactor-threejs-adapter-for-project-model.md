---
id: "01kyvy26x"
phase: mvp
title: "Refactor Three.js adapter for the Project model"
status: pending
priority: medium
type: feature
dependencies: ["01kyvh0we", "01kyvxzp6"]
tags: ["adapter", "threejs", "protocol", "breaking-change"]
created_at: 2026-07-31
---

# Refactor Three.js adapter for the Project model

## Objective

Update the Three.js adapter (`adapters/threejs/`) to the **Project model**, per
the updated protocol spec (`[[01kyvh0we]]`) and the refactored TypeScript SDK it
wraps (`[[01kyvxzp6]]`). Apps should declare a **Project** and get matched via a
**policy** — no client-side matchmaking.

Builds on the Three.js pool support (`[[01kxjn8qn]]`). Blocked on the spec + TS
SDK refactor.

## Tasks

- [ ] Replace the `namespace` option/param with `project`.
- [ ] Expose the SDK's policy-based `join(project, { policy })` through the
      adapter so apps join a Project and land in a session without running
      matchmaking themselves.
- [ ] Update the adapter's pool helpers to the policy model (keep the legacy
      client-config path only where it still works, i.e. implicit/non-lockdown).
- [ ] Surface the new/renamed errors.
- [ ] Update the adapter's examples/snippets and inline docs (coordinate with the
      in-progress docs polish `[[01kytdt10]]`).

## Acceptance Criteria

- The adapter takes a `project` (not `namespace`) and offers policy-based join.
- An app can join a Project and be matched into a session via a declared policy
  with no client-side matchmaking code.
- No residual `namespace` public surface; adapter tests/examples updated.
