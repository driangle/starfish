---
id: "01kz68fqr"
title: "Fix spec vocabulary inconsistencies: media resource in section 4.3, retain/retained in 4.9 reserved list"
status: completed
priority: medium
phase: critical-feedback
dependencies: []
tags: ["bug"]
touches: ["protocol"]
created_at: 2026-08-04
completed_at: 2026-08-04
---

# Fix spec vocabulary inconsistencies: media resource in section 4.3, retain/retained in 4.9 reserved list

## Objective

Fix two internal inconsistencies in `protocol/spec/starfish-v0.1.md` surfaced
while authoring the normative schema
([01kz0gdtb](01kz0gdtb-author-normative-json-schema-for-the-starfish-wire.md)).
Neither is a wire-format bug — the schema already models the frames correctly by
keeping `resource` open and allowing `retain`/`retained` — but the prose
vocabulary lists are self-contradictory and should be reconciled so the schema
and spec agree.

## Tasks

- [x] §4.3 now names `media` as the optional media-plane resource, cross-linked
      to §18 ("The optional media plane adds one more, `media`, on servers that
      advertise media support.").
- [x] §4.9's reserved-header-fields list now includes `retain` and `retained`
      (alongside the existing `execAt`).
- [x] Added `execAt`, `retain`, and `retained` to the top-of-§4 `StarfishHeader`
      TypeScript type so it matches the §4.6 optional-field table. The §4 type,
      §4.6 table, and §4.9 reserved list are now mutually consistent (4 required +
      14 optional = 18 header fields across all three).

## Acceptance Criteria

- §4.3 resource vocabulary accounts for `media`.
- §4.9 reserved list includes `retain` and `retained`.
- The §4 envelope type, §4.6 optional-field table, and §4.9 reserved list are
  mutually consistent about which header fields exist.
