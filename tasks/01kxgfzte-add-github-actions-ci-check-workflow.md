---
id: "01kxgfzte"
title: "Add GitHub Actions CI check workflow"
status: completed
priority: high
phase: mvp
dependencies: []
tags: ["ci", "github-actions"]
touches: ["tooling"]
created_at: 2026-07-14
completed_at: 2026-07-14
---

# Add GitHub Actions CI check workflow

## Objective

Create a `.github/workflows/ci.yml` workflow that runs the project's existing `make check` target on every PR and push to dev/main. This ensures all lint, format-check, type-check, and unit tests pass before merging.

## Tasks

- [x] Create `.github/workflows/ci.yml`
- [x] Trigger on pull_request and push to dev/main branches
- [x] Set up Node.js 20, Python 3.10+, Go 1.26, and Swift toolchain
- [x] Run `make check` which covers all packages (TS SDK, TS server, Python SDK, Go server, Swift SDK, adapters, integration type-checks)
- [x] Cache npm, pip, and Go module dependencies for faster runs

## Acceptance Criteria

- Workflow runs on PRs and pushes to dev/main
- All existing `make check` targets execute successfully
- Dependencies are cached for performance
- Workflow matrix or sequential steps cover all language toolchains needed
