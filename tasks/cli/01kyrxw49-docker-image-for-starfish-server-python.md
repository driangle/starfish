---
title: "Docker image for Starfish server (Python)"
id: "01kyrxw49"
status: completed
priority: medium
type: chore
tags: ["docker", "ci", "deployment"]
touches: ["server/python", "tooling"]
phase: mvp
created_at: "2026-07-30"
completed_at: 2026-07-30
---

# Docker image for Starfish server (Python)

## Objective

Create a Docker image for the Python Starfish server (`servers/python/`) and
publish it to GitHub Container Registry (ghcr.io) as part of the release
workflow. Mirrors the completed Go server image task (`01kxgjazj`), which is the
reference for structure and the CI wiring.

The Python server is a v0.2 deliverable, so this Dockerization sits in v0.2.

## Tasks

- [x] Create a `Dockerfile` in `servers/python/` with a multi-stage build
      (build/deps stage installs from `pyproject.toml` into a venv; slim runtime
      stage on `python:3.12-slim` copies the venv + `src/`)
- [x] Add a `.dockerignore` to exclude `__pycache__/`, `.ruff_cache/`, tests, and dev artifacts
- [x] Set the container entry point to start the server listening on port 8080
- [x] Extend the release CI to build and push the image to `ghcr.io` on `v*` tags,
      tagging with the git version and `latest`
- [x] Verify the image runs: listens on port 8080, serves WebSocket at `/starfish`

## Acceptance Criteria

- A `Dockerfile` exists in `servers/python/` that produces a minimal image
  (multi-stage; runtime image carries only the installed package + runtime deps)
- A GitHub Actions workflow builds and pushes the image to
  `ghcr.io/driangle/starfish-server-python` on `v*` tag pushes
- The image exposes port 8080 and starts the server by default
- The image size is kept small (multi-stage build, slim base, no build toolchain in runtime)
