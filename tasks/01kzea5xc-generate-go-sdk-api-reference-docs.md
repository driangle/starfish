---
id: "01kzea5xc"
title: "Generate Go SDK API reference docs"
status: completed
priority: low
type: docs
effort: small
phase: mvp
dependencies: ["01kzea5pr"]
tags: ["docs", "api-reference", "sdk-golang"]
touches: ["sdk/golang"]
context: ["sdks/golang/starfish/doc.go", "sdks/golang/README.md"]
created_at: 2026-08-07
completed_at: 2026-08-07
---

# Generate Go SDK API reference docs

## Objective

Produce a static, godoc-style API reference for the Go SDK and publish it under
the docs-site slot defined by the foundation task (`01kzea5pr`). The Go SDK
already has a package-level `doc.go` and rich exported doc comments; this task
renders them to committed, browsable HTML that lives with the rest of the docs
(complementing — not replacing — the separate pkg.go.dev publishing task
`01kxaezxy`).

All work stays inside `sdks/golang/` — no shared docs/build files.

## Tasks

- [x] Choose a static godoc HTML generator (e.g. `pkgsite`/`godoc-static`) and
      record the choice + invocation in the SDK README
- [x] Add the conventional doc target (per the foundation's convention) that
      renders the `starfish` package docs to static HTML in
      `docs/public/api/go/`
- [x] Ensure `doc.go` and exported symbols render with correct cross-links and
      that examples (if any) appear
- [x] Confirm the docs-site aggregation picks it up and it serves under
      `/starfish/api/go/`

## Acceptance Criteria

- The SDK's doc target renders the Go package documentation to a self-contained
  static HTML reference
- Output lands in `docs/public/api/go/` and is reachable from the docs site's
  SDK API Reference section
- Only files under `sdks/golang/` are added/modified by this task
