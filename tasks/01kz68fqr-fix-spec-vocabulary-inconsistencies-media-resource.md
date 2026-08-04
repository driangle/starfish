---
id: "01kz68fqr"
title: "Fix spec vocabulary inconsistencies: media resource in section 4.3, retain/retained in 4.9 reserved list"
status: pending
priority: medium
phase: critical-feedback
dependencies: []
tags: ["bug"]
created_at: 2026-08-04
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

- [ ] §4.3 lists the resource vocabulary as `client, session, topic, message,
      presence, data, pool, rtc, heartbeat, clock, ack` (11) but the media plane
      (§18, e.g. `media/map` in §18.4) uses `resource: "media"`. Add `media` to
      the §4.3 list (or explicitly note the media-plane resources are defined in
      §18).
- [ ] §4.9's reserved-header-fields list omits `retain` and `retained`, even
      though §4.6 defines both as header fields and §8.4 relies on them. Add
      `retain` and `retained` to the §4.9 reserved list (it already includes
      `execAt`).
- [ ] Re-scan §4.6/§4.9 against the top-of-§4 `StarfishHeader` TypeScript type —
      the type omits `execAt`/`retain`/`retained` that §4.6 documents; decide
      whether to add them to the type for consistency.

## Acceptance Criteria

- §4.3 resource vocabulary accounts for `media`.
- §4.9 reserved list includes `retain` and `retained`.
- The §4 envelope type, §4.6 optional-field table, and §4.9 reserved list are
  mutually consistent about which header fields exist.
