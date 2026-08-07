---
id: "01kyvxzp8"
phase: mvp
title: "Refactor p5.js adapter for the Project model"
status: completed
priority: medium
type: feature
dependencies: ["01kyvh0we", "01kyvxzp6"]
tags: ["adapter", "p5js", "protocol", "breaking-change"]
touches: ["adapters"]
created_at: 2026-07-31
completed_at: 2026-08-01
---

# Refactor p5.js adapter for the Project model

## Objective

Update the p5.js adapter (`adapters/p5js/`) to the **Project model**, per the
updated protocol spec (`[[01kyvh0we]]`) and the refactored TypeScript SDK it
wraps (`[[01kyvxzp6]]`). Sketch authors should declare a **Project** and get
matched via a **policy** — no client-side matchmaking.

Builds on the p5.js pool support (`[[01kxjn8q4]]`). Blocked on the spec + TS SDK
refactor.

## Tasks

- [x] Replace the `namespace` option/param with `project`.
- [x] Expose the SDK's policy-based `join(project, { policy })` through the
      adapter's ergonomics so sketches join a Project and land in a session
      without running matchmaking themselves.
- [x] Update the adapter's pool helpers to the policy model (keep the legacy
      client-config path only where it still works, i.e. implicit/non-lockdown).
- [x] Surface the new/renamed errors to sketch authors.
- [x] Update the adapter's own examples/snippets and inline docs.

## Acceptance Criteria

- The adapter takes a `project` (not `namespace`) and offers policy-based join.
- A sketch can join a Project and be matched into a session via a declared
  policy with no client-side matchmaking code.
- No residual `namespace` public surface; adapter tests/examples updated.
