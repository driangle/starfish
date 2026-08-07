---
id: "76498"
title: "Remove fictional and stale documentation (fabricated v1→v2 migration guide; stale api-review citations)"
status: completed
dependencies: []
tags: ["documentation"]
touches: ["docs"]
sync_source: github
external_id: "28"
phase: critical-feedback
completed_at: 2026-08-02
---

## Summary

Some docs describe things that do not exist or are out of date, which is worse than no docs — they actively mislead.

## Evidence

- **Fabricated migration guide.** `docs/guide/migration-v1-v2.md` is a full "Migration Guide: v1 to v2" claiming "All SDKs have been updated to v2." There is no v1 or v2 — the spec is **v0.1**, packages are at **0.0.x–0.1.0**, and `CLAUDE.md` explicitly states nothing is released and migration notes aren't needed. It appears to be documenting an internal envelope refactor dressed up as protocol versioning.
- **Stale api-review line citations.** The api-review docs under `docs/internal/` cite real files but with line numbers that have since moved — e.g. a `ClientIdentity` citation at `types.ts:77` where line 77 is now `StarfishHeader`. The reviews are genuine engineering, but the citations rot silently.

## Impact

A reader following the migration guide is chasing fiction; a reader following api-review citations lands on the wrong code. Both undermine trust in the docs that *are* accurate.

## Suggested fix

- Delete `docs/guide/migration-v1-v2.md` (or rewrite it as an internal changelog of the envelope refactor, clearly not a protocol-version migration).
- Either de-line-reference the api-reviews (cite symbols, not line numbers) or add a check that flags stale references. Consider moving point-in-time reviews under a dated folder so staleness is expected rather than misleading.

---
Source: https://github.com/driangle/starfish/issues/28
