---
id: "01kyfabw6"
phase: mvp
title: "Unify participant identity type model in TS SDK"
status: completed
priority: medium
dependencies: ["01kxnr7p9"]
tags: ["typescript", "sdk", "api", "ts-api-review"]
touches: ["sdk/typescript"]
created_at: 2026-07-26
completed_at: 2026-08-05
---

# Unify participant identity type model in TS SDK

## Objective

Fix finding **H1** from the API review (`docs/internal/api-reviews/2026-07-26-ts-sdk.md`). The
"participant" concept is modeled by four overlapping, hand-duplicated types with no
shared structure: `ClientIdentity {name,role,meta}` (`types.ts:77`), `JoinOptions
{name,role,meta,create}` (`types.ts:117`), `ClientInfo {id,name,role,meta}`
(`types.ts:124`), and `PoolMember {id,attributes}` (`pool-types.ts:5`). Adding a
field to `ClientIdentity` silently drifts from the others. The metadata bag is also
`meta` in the session/messaging plane but `attributes` in the pool plane, and a peer
is `ClientInfo` in `peers$` but `PoolMember` in `PoolMatchedEvent.peers` — forcing
consumers to manually reconcile `id`/`attributes` ↔ `ClientInfo`/`meta`.

Since the project is pre-release, breaking changes are acceptable — prefer the
correct shape over compatibility.

## Tasks

- [x] Make `JoinOptions extends ClientIdentity { create?: boolean }` and
      `ClientInfo extends ClientIdentity { id: string }`
- [x] Align `PoolMember` with the identity model (extend/compose `ClientInfo`, or at
      minimum share the identity fields)
- [x] Unify the metadata field name on `meta` everywhere (rename `attributes` in
      `PoolMember`, `PoolEnterOptions`, and the `proposal$` payload)
- [x] Update the pool wire (de)serialization and any server-facing payloads that used
      `attributes`, plus all internal usages and tests
- [x] Verify `PoolMatchedEvent.peers` and `peers$` now share a compatible shape
- [x] Run the SDK verification suite (`npm run check`, `lint`, `format:check`, `test`)

## Acceptance Criteria

- A single coherent identity model: `ClientIdentity` is the shared base; `JoinOptions`
  and `ClientInfo` extend it; `PoolMember` is compatible
- One metadata field name (`meta`) is used across session, messaging, and pool planes
- A peer obtained via a pool match can be used against `peers$`/`ClientInfo` without
  manual field reconciliation
- All four SDK checks pass
