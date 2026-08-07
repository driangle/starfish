---
id: "01kz8ytse"
title: "Unify participant metadata field on meta in p5.js and Three.js adapters"
status: pending
priority: low
phase: mvp-follow-up
dependencies: ["01kyfabw6"]
tags: ["typescript", "adapter", "api"]
touches: ["adapters"]
created_at: 2026-08-05
---

# Unify participant metadata field on meta in p5.js and Three.js adapters

## Objective

Follow-up to `01kyfabw6` (TS SDK identity unification, finding H1). The SDK now
exposes participant metadata as a single field, `meta`, across the session,
messaging, and pool planes. The **p5.js** and **Three.js** adapters, however,
still name the same concept `attributes` on their own public options
(`StarfishP5Options`/`StarfishThreeOptions`, `PoolOptions`, `PolicyPoolOptions`).

To keep the adapters compiling and functional, `01kyfabw6` mapped the adapter's
`attributes` to the SDK's `meta` at each boundary call site (`pool-manager.ts`,
`connect.ts`) rather than renaming the adapter's public field. That perpetuates
H1's naming inconsistency one layer up: a consumer sets `attributes` on the
adapter but sees `meta` everywhere in the SDK.

Since the project is pre-release, rename the adapter's public metadata field to
`meta` and drop the boundary translation so the whole stack uses one name.

## Tasks

- [ ] Rename `attributes` → `meta` on the p5.js adapter public types
      (`StarfishP5Options`, `PoolOptions`, `PolicyPoolOptions` in `types.ts`)
- [ ] Rename `attributes` → `meta` on the Three.js adapter public types
- [ ] Remove the boundary `attributes → meta` mapping in each adapter's
      `pool-manager.ts` (ad-hoc `join` + `joinByPolicy`) and `connect.ts`, passing
      `meta` straight through
- [ ] Update adapter tests and any example projects that pass `attributes`
- [ ] Run each adapter's verification suite (`npm run check`, `lint`,
      `format:check`, `test`)

## Acceptance Criteria

- The p5.js and Three.js adapters expose participant metadata as `meta`, matching
  the SDK; no `attributes` remains in adapter public options
- No boundary field translation is needed — adapter `meta` flows straight into
  the SDK's `meta`
- All adapter checks pass for both packages
