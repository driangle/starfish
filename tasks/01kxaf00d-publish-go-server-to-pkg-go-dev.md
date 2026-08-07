---
title: "Publish Go server to pkg.go.dev"
id: "01kxaf00d"
status: completed
priority: medium
type: chore
tags: ["publish", "server", "golang"]
touches: ["server/golang", "tooling", "docs"]
phase: mvp
created_at: "2026-07-12"
dependencies: [01kwyst5m, 01kxgg8s0]
completed_at: 2026-07-14
---

# Publish Go server to pkg.go.dev

## Objective

Set up the Go server (`servers/golang`) for public distribution via pkg.go.dev so users can import it as a library or use it as a binary.

## Tasks

- [x] Ensure `go.mod` is properly configured with the correct module path
- [x] Add a LICENSE file if not present
- [x] Tag a release version (e.g. `servers/golang/v0.1.0`)
- [x] Verify the module appears on pkg.go.dev after tagging
- [x] Add installation/usage instructions to the server README

## Acceptance Criteria

- The Go server module is importable via `go get`
- The module page is live on pkg.go.dev with correct documentation
