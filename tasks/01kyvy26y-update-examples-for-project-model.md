---
id: "01kyvy26y"
phase: mvp
title: "Update example projects for the Project model"
status: pending
priority: medium
type: feature
dependencies: ["01kyvxzp6", "01kyvy26v", "01kyvy26w", "01kyvxzp8", "01kyvy26x"]
tags: ["examples", "protocol", "breaking-change"]
created_at: 2026-07-31
---

# Update example projects for the Project model

## Objective

Update the example projects to the **Project model**, per the updated protocol
spec (`[[01kyvh0we]]`) and the refactored SDKs/adapters. Examples should declare
a **Project** and use **policy-based join** instead of client-side pool
matchmaking. Mirrors the earlier envelope-refactor examples update
(`[[01kxrcs1e]]`).

Blocked on the SDK and adapter refactors (`[[01kyvxzp6]]`, `[[01kyvy26v]]`,
`[[01kyvy26w]]`, `[[01kyvxzp8]]`, `[[01kyvy26x]]`).

## Tasks

- [ ] Update the TypeScript, Python, and Go SDK example projects to declare a
      `project` and use `join(project, { policy })`.
- [ ] Update the p5.js and Three.js adapter example projects likewise.
- [ ] Refactor the pool-matchmaking examples (`[[01kxjn8rv]]`, `[[01kxjn8st]]`,
      `[[01kxjn8t7]]`, `[[01kxjn8tq]]`) to the declared-policy model — the example
      should provision a Project with a policy (or document the provisioning step)
      and have clients join by policy rather than creating pools client-side.
- [ ] Update example READMEs to explain the Project + provisioning + policy flow.

## Acceptance Criteria

- All example projects declare a `project` and match via a declared policy; no
  client-side pool creation in the primary examples.
- Pool-matchmaking examples demonstrate the provision-a-Project-then-join-by-policy
  flow.
- Examples run against a refactored server; READMEs updated; no stray
  `namespace` usage.
