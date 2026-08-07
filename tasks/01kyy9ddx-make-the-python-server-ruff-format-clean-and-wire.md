---
title: "Make the Python server ruff-format clean and wire into format-check"
id: "01kyy9ddx"
phase: mvp
status: completed
priority: low
type: chore
tags: ["server", "python", "tooling", "tech-debt"]
touches: ["server/python", "tooling"]
created_at: "2026-08-01"
completed_at: 2026-08-07
---

# Make the Python server ruff-format clean and wire into format-check

## Description

`servers/python/` is linted (`ruff check`, via `make check-server-python`) but was
never `ruff format`-clean: `ruff format --check src/ tests/` currently reports
~36 files that would be reformatted (mostly pre-existing test files, plus some
`src/`). Because of that, the Python server is **not** wired into the top-level
`make format-check` — adding it today would immediately fail CI.

This task closes that gap: reformat the tree and add the `format-check` targets so
formatting is enforced going forward. Mirror the `sdks/python` pattern
(`format-sdk-python` / `format-check-sdk-python`, which run `ruff format` /
`ruff format --check`).

Note: the TypeScript server has the analogous gap (not in `format-check`) —
tracked separately in `[[01kyy9ewe]]`.

## Tasks

- [x] Run `ruff format src/ tests/` in `servers/python/` and commit the churn as
      a standalone, formatting-only change (keep it separate from behavior edits).
- [x] Add a `format-server-python` target (`ruff format src/ tests/`) and wire it
      into the top-level `format` target.
- [x] Add a `format-check-server-python` target (`ruff format --check src/ tests/`)
      and wire it into the top-level `format-check` target.
- [x] Add both targets to the `.PHONY` line.
- [x] Confirm `make format-check` and `make check-server-python` both pass.

## Acceptance Criteria

- `ruff format --check src/ tests/` passes in `servers/python/`.
- `make format-check` includes and passes the Python server.
- No behavioral changes — formatting only.
