---
title: "Move TypeScript SDK API review into docs/internal"
id: "01kyst72s"
status: completed
priority: low
type: chore
tags: ["docs", "internal", "ts-api-review"]
touches: ["docs"]
created_at: "2026-07-30"
completed_at: 2026-07-30
---

# Move TypeScript SDK API review into docs/internal

## Description

API reviews are internal-only and belong under `docs/internal/` (excluded from the
public VitePress build via `srcExclude: ["internal/**"]`). The p5.js adapter review
already lives at `docs/internal/api-reviews/p5js-adapter.md`. The earlier
TypeScript SDK review is still at `sdks/typescript/docs/api-review.md` and should
move for consistency so all API reviews share one internal location and convention.

## Tasks

- [x] `git mv sdks/typescript/docs/api-review.md docs/internal/api-reviews/ts-sdk.md`
      (remove the now-empty `sdks/typescript/docs/` dir if nothing else lives there)
- [x] Update the `_Task: … · Scope: …_` header line in the moved file if it names the
      old path
- [x] Update references to `sdks/typescript/docs/api-review.md` in the TS SDK
      remediation tasks (`01kyfabsa`, `01kyfad01`, `01kyfad04`, `01kyfad06`) to point
      at the new path
- [x] Grep the repo for any remaining links to the old path and fix them
      (`grep -rn "typescript/docs/api-review" .`)
- [x] Run `taskmd validate`

## Acceptance Criteria

- The TS SDK review lives at `docs/internal/api-reviews/ts-sdk.md` and is excluded
  from the public docs site
- No references to the old `sdks/typescript/docs/api-review.md` path remain
- `taskmd validate` passes
