---
title: "Docker image for Starfish server (TypeScript)"
id: "01kyrxw48"
status: completed
priority: medium
type: chore
tags: ["docker", "ci", "deployment"]
touches: ["server/typescript", "tooling"]
phase: mvp
created_at: "2026-07-30"
completed_at: 2026-07-30
---

# Docker image for Starfish server (TypeScript)

## Objective

Create a Docker image for the TypeScript Starfish server (`servers/typescript/`)
and publish it to GitHub Container Registry (ghcr.io) as part of the release
workflow. Mirrors the completed Go server image task (`01kxgjazj`), which is the
reference for structure and the CI wiring.

## Tasks

- [x] Create a `Dockerfile` in `servers/typescript/` with a multi-stage build
      (build stage on `node:22-alpine` running `npm ci` + `npm run build`;
      runtime stage on `node:22-alpine` with only production deps + `dist/`)
- [x] Add a `.dockerignore` to exclude `node_modules/`, `dist/`, tests, and dev artifacts
- [x] Set the container entry point to the built server (`node dist/main.js`,
      exposed by the `starfish-server` bin) listening on port 8080
- [x] Extend the release CI to build and push the image to `ghcr.io` on `v*` tags,
      tagging with the git version and `latest`
- [x] Verify the image runs: listens on port 8080, serves WebSocket at `/starfish`

## Acceptance Criteria

- A `Dockerfile` exists in `servers/typescript/` that produces a minimal image
  (multi-stage; runtime image carries only production deps + `dist/`)
- A GitHub Actions workflow builds and pushes the image to
  `ghcr.io/driangle/starfish-server-typescript` on `v*` tag pushes
- The image exposes port 8080 and starts the server by default
- The image size is kept small (multi-stage build, `--omit=dev`, alpine base)
