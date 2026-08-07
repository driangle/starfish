---
id: "01kyvy2ge"
phase: mvp
title: "Update documentation for the Project control-plane model"
status: completed
priority: medium
type: feature
dependencies: ["01kyvh0we", "01kyvxzp6", "01kyvxzp4"]
tags: ["docs", "protocol", "control-plane"]
touches: ["docs"]
created_at: 2026-07-31
completed_at: 2026-08-07
---

# Update documentation for the Project control-plane model

## Objective

Update the documentation surfaces (the VitePress site in `docs/`, user guide,
cookbook, API reference) to the **Project control-plane model**, per the updated
protocol spec (`[[01kyvh0we]]`), the refactored TypeScript SDK (`[[01kyvxzp6]]`),
and the refactored TypeScript server (`[[01kyvxzp4]]`).

Blocked on the spec + reference SDK/server refactors so docs describe the final
API. Mirrors the earlier envelope-refactor docs update (`[[01kxrcs3y]]`).

## Tasks

- [x] Add/replace the **Projects** concept page (folds the former Namespaces
      page): isolation + declared configuration, implicit vs declared modes,
      zero-config local-dev story.
- [x] Add a **Control Plane (Project Provisioning API)** reference page:
      `/admin/projects` CRUD, management-key auth, Project config +
      MatchmakingPolicy schemas.
- [x] Add a **matchmaking-as-policy** guide and update the existing pool docs
      (`[[01kxkvkkf]]`, `[[01kxkvkw3]]`) to show `join(project, { policy })` and
      declared policies instead of client-supplied pool config.
- [x] Update the user guide, cookbook recipes, and API reference to `project`
      (not `namespace`) and the new join ergonomics.
- [x] Update the error reference with `project.forbidden`, `project.not_found`,
      `project.lockdown`, `pool.policy_not_found`, `pool.policy_required`.
- [x] Sweep all docs for stray "namespace" references.

## Acceptance Criteria

- Docs present Projects (not Namespaces), the control-plane provisioning API, and
  matchmaking-as-policy, with correct schemas and examples.
- Pool/matchmaking docs show policy-based join; user guide/cookbook/API reference
  use `project` and the new errors.
- No stray "namespace" terminology remains in the docs site.
