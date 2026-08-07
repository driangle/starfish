---
title: "Make the TypeScript server prettier-clean and wire into format-check"
id: "01kyy9ewe"
phase: mvp
status: completed
priority: low
type: chore
tags: ["server", "typescript", "tooling", "tech-debt"]
touches: ["server/typescript", "tooling"]
created_at: "2026-08-01"
completed_at: 2026-08-07
---

# Make the TypeScript server prettier-clean and wire into format-check

## Description

`servers/typescript/` is type-checked, eslint-linted, and unit-tested (via
`make check-server-typescript` / `lint-server-typescript`), but it is **not** in
the top-level `make format-check`, and it is not prettier-clean: `prettier --check`
reports ~41 files with code-style issues. Unlike the other TS projects
(`sdks/typescript`, `adapters/p5js`, `tests/integration`, `examples/typescript`),
the server has **no prettier setup at all** — no `prettier` dependency in
`package.json` and no `.prettierrc`.

This is the TypeScript-side counterpart to the Python server formatting gap
(`[[01kyy9ddx]]`). Close it so formatting is enforced consistently across all
projects.

## Tasks

- [x] Add `prettier` as a devDependency in `servers/typescript/package.json` and a
      `.prettierrc` (match the config used by `sdks/typescript`).
- [x] Run `prettier --write .` in `servers/typescript/` and commit the churn as a
      standalone, formatting-only change (separate from behavior edits).
- [x] Add a `format-check-server-typescript` target (`prettier --check .`) and wire
      it into the top-level `format-check` target.
- [x] Add `prettier --write (servers/typescript)` to the top-level `format` target.
- [x] Add the new target(s) to the `.PHONY` line.
- [x] Confirm `make format-check` and `make check-server-typescript` both pass.

## Acceptance Criteria

- `prettier --check .` passes in `servers/typescript/`.
- `make format-check` includes and passes the TypeScript server.
- No behavioral changes — formatting/config only.
